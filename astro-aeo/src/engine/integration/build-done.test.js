import { afterEach, describe, expect, test, vi } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { hostname, tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolveConfig } from '../config/config.js';
import { createPluginDispatcher } from '../../request/plugins/build/dispatcher.js';
import { createSemanticPlugin } from '../../graph/semantic/semantic-plugin.js';
import { createGraph } from '../../entries/schema.js';
import { createLocaleSnapshot } from '../../base/shared/locale.js';
import { onBuildDone } from './build-done.js';
import { runDoctor } from '../../commands/doctor/doctor.js';
import * as privateLock from '../../base/cache/private-lock.js';
import * as diagnosticsManifest from '../../base/cache/diagnostics.js';
import * as schemaCorpus from '../../graph/semantic/schema-corpus.js';
import * as evidence from '../../base/cache/evidence.js';
import * as distHtml from '../../content/page/build/dist-html.js';
import { PACKAGE_ROOT } from '../../../test/setup/paths.js';

vi.mock('../../base/cache/private-lock.js', { spy: true });
vi.mock('../../base/cache/diagnostics.js', { spy: true });
vi.mock('../../graph/semantic/schema-corpus.js', { spy: true });
vi.mock('../../base/cache/evidence.js', { spy: true });
vi.mock('../../content/page/build/dist-html.js', { spy: true });

// The module is spied on above, so a wrapper needs the real lock from the unmocked module.
const { acquirePrivateLock: realAcquirePrivateLock } = await vi.importActual('../../base/cache/private-lock.js');
const { createDistHtmlSource: realCreateDistHtmlSource } = await vi.importActual('../../content/page/build/dist-html.js');
const roots = [];

test('exposes reciprocal version data to hooks and writes scoped archives through the shared writer', async () => {
  const files = fixture('<html><head><title>Home</title></head><body></body></html>');
  for (const pathname of ['/guide', '/old/guide']) {
    mkdirSync(join(files.dist, pathname), { recursive: true });
    writeFileSync(join(files.dist, pathname, 'index.html'), '<html lang="en"><head><title>Guide</title></head><body><main>Guide</main></body></html>');
  }
  const resolved = resolveConfig({
    site: { defaultLocale: 'en' },
    corpus: {
      versions: { current: 'v2', order: ['v1'] },
      manifest: { enabled: true },
      chunks: { enabled: true },
      compression: { gzip: true },
    },
  });
  const observed = [];
  const dispatcher = await createPluginDispatcher({
    command: 'build',
    internalPlugins: [createSemanticPlugin(resolved)],
    plugins: [
      {
        name: 'versions-review',
        apiVersion: 1,
        setup(api) {
          api.on('page:transform', ({ value }) => {
            observed.push(value);
          });
        },
      },
    ],
  });
  const env = environment(files.root, dispatcher);
  env.catalogModules = [
    {
      module: './versions.js',
      namespace: {
        default: {
          listPages() {
            return [
              { pathname: '/guide', versionGroup: 'guide', markdown: '# Current' },
              { pathname: '/old/guide', version: 'v1', versionGroup: 'guide', markdown: '# Archive' },
            ];
          },
        },
      },
    },
  ];
  env.resolvedRoutePaths = new Set(['/guide', '/old/guide']);
  const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/guide' }, { pathname: '/old/guide' }], logger }, env);
  writer.commit();
  expect(observed.map((page) => page.version)).toEqual(['v2', 'v1']);
  expect(observed.every((page) => page.alternates.some((alternate) => alternate.kind === 'version'))).toBe(true);
  expect(observed.every((page) => !('_generatedVersionAlternates' in page))).toBe(true);
  const manifest = JSON.parse(readFileSync(join(files.dist, 'llms/manifest.json'), 'utf8'));
  expect(manifest.pages.map((page) => page.version)).toEqual(['v2', 'v1']);
  expect(manifest.artifacts.some((artifact) => artifact.version === 'v1' && artifact.encoding === 'gzip')).toBe(true);
  const archive = JSON.parse(readFileSync(join(files.dist, 'v1/llms/manifest.json'), 'utf8'));
  expect(archive.pages.every((page) => page.version === 'v1')).toBe(true);
  expect(archive.artifacts.every((artifact) => artifact.version === 'v1')).toBe(true);
  expect(readFileSync(join(files.dist, 'llms-full.txt'), 'utf8')).toContain('# Current');
  expect(readFileSync(join(files.dist, 'llms-full.txt'), 'utf8')).not.toContain('# Archive');
  expect(readFileSync(join(files.dist, 'v1/llms-full.txt'), 'utf8')).toContain('# Archive');
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(html) {
  const root = mkdtempSync(join(tmpdir(), 'aeo-build-pipeline-'));
  roots.push(root);
  const dist = join(root, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'index.html'), html);
  return { root, dist, dir: pathToFileURL(`${dist}/`) };
}

function config(overrides = {}) {
  return resolveConfig({
    markdown: { enabled: false, alternateLink: 'never' },
    corpus: { index: { enabled: false }, full: { enabled: false } },
    ...overrides,
  });
}

function environment(root, dispatcher, diagnostics = []) {
  return {
    siteUrl: 'https://example.test',
    base: '',
    trailingSlash: 'never',
    buildFormat: 'directory',
    projectRoot: root,
    routeEntrypoints: new Map(),
    resolvedRoutePaths: new Set(['/']),
    resolvedRouteMatchers: [],
    diagnostics,
    runtimeCorpora: false,
    catalogModules: [],
    markdownRenderers: [],
    pluginDispatcher: dispatcher,
  };
}

const logger = { info() {}, warn() {} };

describe('staged build plugin pipeline', () => {
  test('prepares IndexNow state atomically without resolving or submitting a key', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config({
      discovery: {
        sitemap: { mode: 'disabled' },
        indexNow: {
          enabled: true,
          state: 'public',
          key: { source: 'env', name: 'INDEXNOW_BUILD_KEY' },
        },
      },
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined));
    const publicPath = join(files.dist, '.well-known', 'astro-aeo-indexnow-v1.json');
    const privateRoot = join(files.root, '.astro', 'aeo-cache', 'indexnow');
    expect(existsSync(publicPath)).toBe(false);
    expect(existsSync(join(privateRoot, 'pending-v1.json'))).toBe(false);

    writer.commit();

    const state = JSON.parse(readFileSync(publicPath, 'utf8'));
    const queue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    const prepare = JSON.parse(readFileSync(join(privateRoot, 'prepare-input-v1.json'), 'utf8'));
    expect(state).toMatchObject({ version: 1, origin: 'https://example.test' });
    expect(state.current.urls).toHaveLength(1);
    expect(queue.origins[0]).toMatchObject({
      origin: 'https://example.test',
      mode: 'public',
      targetDigest: state.digest,
      key: { source: 'env', name: 'INDEXNOW_BUILD_KEY' },
    });
    expect(queue.origins[0].operations).toEqual([
      {
        url: 'https://example.test/',
        operation: 'upsert',
        fingerprint: state.current.urls[0].fingerprint,
      },
    ]);
    expect(prepare.current).toEqual(state.current.urls);
    expect(readFileSync(publicPath, 'utf8')).not.toContain('INDEXNOW_BUILD_KEY');
    expect(statSync(privateRoot).mode & 0o777).toBe(0o700);
    for (const filename of ['pending-v1.json', 'ack-v1.json', 'prepare-input-v1.json']) {
      expect(statSync(join(privateRoot, filename)).mode & 0o777).toBe(0o600);
    }
  });

  test('keeps IndexNow state advancement when the processing cache is disabled', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config({
      cache: { enabled: false },
      discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'public' } },
    });
    const diagnostics = [];
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined, diagnostics));
    writer.commit();
    const publicPath = join(files.dist, '.well-known', 'astro-aeo-indexnow-v1.json');
    const privateRoot = join(files.root, '.astro', 'aeo-cache', 'indexnow');
    expect(existsSync(publicPath)).toBe(true);
    expect(existsSync(join(privateRoot, 'pending-v1.json'))).toBe(true);
    expect(diagnostics.some((diagnostic) => diagnostic.code === 'indexnow-state-read-only')).toBe(false);
  });

  test('advances IndexNow state and logs once when a legacy processing cache resets', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const cacheRoot = join(files.root, '.astro', 'aeo-cache', 'processing-v1');
    const legacyBlob = createHash('sha256').update('{"markdown":"# Legacy"}').digest('hex');
    mkdirSync(join(cacheRoot, 'blobs'), { recursive: true });
    writeFileSync(join(cacheRoot, 'blobs', legacyBlob), '{"markdown":"# Legacy"}');
    // The shape 1.4.0 wrote: no producer.
    writeFileSync(join(cacheRoot, 'state.json'), JSON.stringify({ version: 1, entries: { 'extraction-v1:legacy': { blob: legacyBlob } } }));
    const resolved = config({
      discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'private' } },
    });
    const infos = [];
    const diagnostics = [];
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger: { info: (message) => infos.push(message), warn() {} } }, environment(files.root, undefined, diagnostics));
    writer.commit();

    const version = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;
    expect(infos.filter((message) => message.includes('processing cache reset'))).toEqual([`astro-aeo: processing cache reset after an extractor change (an earlier astro-aeo -> astro-aeo ${version}); ` + '1 cached page(s) will be extracted again']);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('indexnow-state-read-only');
    expect(diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('processing-cache-invalid');
    const queue = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'indexnow', 'pending-v1.json'), 'utf8'));
    expect(queue.origins[0].operations).toEqual([expect.objectContaining({ url: 'https://example.test/', operation: 'upsert' })]);
    expect(existsSync(join(cacheRoot, 'blobs', legacyBlob))).toBe(false);
    const state = JSON.parse(readFileSync(join(cacheRoot, 'state.json'), 'utf8'));
    expect(state.producer).toMatchObject({ name: 'astro-aeo', version });
    expect(Object.keys(state.entries).filter((key) => key.startsWith('normalization-v4:'))).toHaveLength(1);

    // The next build on the same producer is warm and logs no reset.
    infos.length = 0;
    const warm = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger: { info: (message) => infos.push(message), warn() {} } }, environment(files.root, undefined, []));
    warm.commit();
    expect(infos.some((message) => message.includes('processing cache reset'))).toBe(false);
    expect(infos).toContainEqual(expect.stringContaining('processing cache 1 hit(s), 0 miss(es)'));
  });

  test('keeps stale outputs while another process holds the processing cache', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const build = async (index) => {
      const warnings = [];
      const writer = await onBuildDone(config({ corpus: { index: { enabled: index }, full: { enabled: false } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger: { info() {}, warn: (message) => warnings.push(message) } }, environment(files.root, undefined, []));
      writer.commit();
      return warnings;
    };
    const llms = join(files.dist, 'llms.txt');

    await build(true);
    expect(existsSync(llms)).toBe(true);
    const lock = join(files.root, '.astro', 'aeo-cache', 'processing-v1', 'lock');
    writeFileSync(lock, `${JSON.stringify({ version: 1, hostname: hostname(), pid: process.pid, nonce: 'held' })}\n`);
    const warnings = await build(false);
    expect(existsSync(llms)).toBe(true);
    expect(warnings.some((message) => message.includes('stale output'))).toBe(true);
    // The kept output is in the ledger, so the deployment facts must hash it too.
    const doctor = await runDoctor([files.root]);
    expect(doctor.checks.find((check) => check.id === 'build-evidence')?.status).toBe('unverified');

    rmSync(lock);
    await build(false);
    expect(existsSync(llms)).toBe(false);
  });

  test('keeps cache entries of unseen pages until the inventory is complete', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    mkdirSync(join(files.dist, 'other'), { recursive: true });
    writeFileSync(join(files.dist, 'other', 'index.html'), '<!doctype html><html><head><title>Other</title></head><body><main>Other</main></body></html>');
    const statePath = join(files.root, '.astro', 'aeo-cache', 'processing-v1', 'state.json');
    const entries = () => Object.keys(JSON.parse(readFileSync(statePath, 'utf8')).entries).filter((key) => key.startsWith('normalization-v4:')).length;
    const build = async (pages) => {
      const writer = await onBuildDone(config(), { dir: files.dir, pages, logger }, environment(files.root, undefined, []));
      writer.commit();
    };

    await build([{ pathname: '/' }, { pathname: '/other' }]);
    expect(entries()).toBe(2);
    // An unreadable page makes the inventory incomplete, so /other survives.
    await build([{ pathname: '/' }, { pathname: '/missing' }]);
    expect(entries()).toBe(2);
    // A complete inventory sweeps the entry nothing used.
    await build([{ pathname: '/' }]);
    expect(entries()).toBe(1);
  });

  test('uses acknowledged fingerprints to queue removals without resubmitting unchanged pages', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config({
      discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'private' } },
    });
    let writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined));
    writer.commit();
    const privateRoot = join(files.root, '.astro', 'aeo-cache', 'indexnow');
    const firstQueue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    const current = firstQueue.origins[0].operations[0];
    writeFileSync(
      join(privateRoot, 'ack-v1.json'),
      `${JSON.stringify(
        {
          version: 1,
          origins: [
            {
              origin: 'https://example.test',
              acknowledged: [
                { url: current.url, fingerprint: current.fingerprint },
                { url: 'https://example.test/removed', fingerprint: 'sha256:' + 'a'.repeat(64) },
              ],
            },
          ],
        },
        null,
        2,
      )}\n`,
    );

    writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined));
    writer.commit();
    const secondQueue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    expect(secondQueue.origins[0].operations).toEqual([{ url: 'https://example.test/removed', operation: 'remove' }]);
    expect(existsSync(join(files.dist, '.well-known', 'astro-aeo-indexnow-v1.json'))).toBe(false);
  });

  // The false-removal defect. A page dropped after the inventory check left the build
  // reporting a complete inventory, so a still-live URL was queued for removal.
  test('withholds removals but still queues additions when a page was silently dropped', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config({
      discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'private' } },
    });
    let writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined));
    writer.commit();
    const privateRoot = join(files.root, '.astro', 'aeo-cache', 'indexnow');
    const firstQueue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    const current = firstQueue.origins[0].operations[0];
    writeFileSync(
      join(privateRoot, 'ack-v1.json'),
      `${JSON.stringify(
        {
          version: 1,
          origins: [
            {
              origin: 'https://example.test',
              acknowledged: [
                { url: current.url, fingerprint: current.fingerprint },
                { url: 'https://example.test/removed', fingerprint: 'sha256:' + 'a'.repeat(64) },
              ],
            },
          ],
        },
        null,
        2,
      )}\n`,
    );

    // /about is genuinely new. /gone has no built HTML, so this build cannot see it.
    mkdirSync(join(files.dist, 'about'), { recursive: true });
    writeFileSync(join(files.dist, 'about', 'index.html'), '<!doctype html><html><head><title>About</title></head><body><main>About</main></body></html>');
    const diagnostics = [];
    writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }, { pathname: '/about' }, { pathname: '/gone' }], logger }, environment(files.root, undefined, diagnostics));
    writer.commit();

    const secondQueue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    const operations = secondQueue.origins[0].operations;
    expect(operations.some((item) => item.operation === 'remove')).toBe(false);
    expect(operations.map((item) => item.url)).toContain('https://example.test/about');
    expect(diagnostics.map(({ code }) => code)).toEqual(expect.arrayContaining(['page-html-unreadable', 'indexnow-inventory-incomplete']));
  });

  // Same defect class as above, reached through the fourth plugin failure code.
  test('withholds removals when malformed plugin diagnostics silently drop a page', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config({
      discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'private' } },
    });
    async function dispatcher() {
      return createPluginDispatcher({
        command: 'build',
        internalPlugins: [createSemanticPlugin(resolved)],
        plugins: [
          {
            name: 'bad-diagnostics',
            apiVersion: 1,
            setup(api) {
              api.on('page:metadata', ({ pathname }) => {
                if (pathname !== '/gone') return;
                return { action: 'keep', diagnostics: [{ code: '', message: 'private' }] };
              });
            },
          },
        ],
      });
    }
    let writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, await dispatcher()));
    writer.commit();
    const privateRoot = join(files.root, '.astro', 'aeo-cache', 'indexnow');
    const firstQueue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    const current = firstQueue.origins[0].operations[0];
    writeFileSync(
      join(privateRoot, 'ack-v1.json'),
      `${JSON.stringify(
        {
          version: 1,
          origins: [
            {
              origin: 'https://example.test',
              acknowledged: [
                { url: current.url, fingerprint: current.fingerprint },
                { url: 'https://example.test/gone', fingerprint: 'sha256:' + 'a'.repeat(64) },
              ],
            },
          ],
        },
        null,
        2,
      )}\n`,
    );

    // /about is genuinely new. /gone is isolated by a plugin failure, so this
    // build cannot see it even though it is still live.
    mkdirSync(join(files.dist, 'about'), { recursive: true });
    writeFileSync(join(files.dist, 'about', 'index.html'), '<!doctype html><html><head><title>About</title></head><body><main>About</main></body></html>');
    mkdirSync(join(files.dist, 'gone'), { recursive: true });
    writeFileSync(join(files.dist, 'gone', 'index.html'), '<!doctype html><html><head><title>Gone</title></head><body><main>Gone</main></body></html>');
    const diagnostics = [];
    writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }, { pathname: '/about' }, { pathname: '/gone' }], logger }, environment(files.root, await dispatcher(), diagnostics));
    writer.commit();

    const secondQueue = JSON.parse(readFileSync(join(privateRoot, 'pending-v1.json'), 'utf8'));
    const operations = secondQueue.origins[0].operations;
    expect(operations.some((item) => item.operation === 'remove')).toBe(false);
    expect(operations.map((item) => item.url)).toContain('https://example.test/about');
    expect(diagnostics.map(({ code }) => code)).toEqual(expect.arrayContaining(['plugin-invalid-diagnostics', 'indexnow-inventory-incomplete']));
  });

  test('does not advance private IndexNow state when its public path is externally owned', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const stateRoute = '/.well-known/astro-aeo-indexnow-v1.json';
    const diagnostics = [];
    const resolved = config({
      discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'public' } },
    });
    const env = environment(files.root, undefined, diagnostics);
    env.resolvedRoutePaths = new Set(['/', stateRoute]);
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
    expect(() => writer.commit()).toThrow(/artifact validation failed/u);
    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'indexnow-state-unavailable',
        severity: 'error',
        pathname: stateRoute,
      }),
    );
    expect(existsSync(join(files.root, '.astro', 'aeo-cache', 'indexnow', 'pending-v1.json'))).toBe(false);
  });

  test('recommended validation includes page-local diagnostics at commit time', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const diagnostics = [];
    const env = environment(files.root, undefined, diagnostics);
    env.markdownRenderers = [
      {
        name: 'diagnostic-renderer',
        module: './diagnostic-renderer.js',
        render: () => ({
          status: 'continue',
          diagnostics: [
            {
              code: 'renderer-page-error',
              severity: 'error',
              message: 'The renderer could not produce the preferred representation.',
            },
          ],
        }),
      },
    ];
    const writer = await onBuildDone(config({ validation: { onBuild: 'recommended', failOn: 'error' } }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);

    expect(diagnostics).toEqual([]);
    expect(() => writer.commit()).toThrow('astro-aeo: artifact validation failed with 1 blocking diagnostic(s).');
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'diagnostics-v1.json'), 'utf8'));
    expect(manifest.pages[0].diagnostics).toEqual([expect.objectContaining({ code: 'renderer-page-error', severity: 'error' })]);
  });

  test('recommended validation gates on the offline audit rules, and the other modes never run them', async () => {
    // A page whose main content is an image alone converts to an empty companion.
    const html = '<!doctype html><html><head><title>Home</title></head><body><main><img src="/a.png" alt=""></main></body></html>';
    const commit = async (/** @type {Record<string, string>} */ validation) => {
      const files = fixture(html);
      const writer = await onBuildDone(config({ validation }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root));
      return () => writer.commit();
    };

    expect(await commit({ onBuild: 'recommended', failOn: 'error' })).toThrow('astro-aeo: artifact validation failed with 1 blocking diagnostic(s).');
    expect(await commit({ onBuild: 'artifacts', failOn: 'warning' })).not.toThrow();
    expect(await commit({ onBuild: 'off', failOn: 'warning' })).not.toThrow();
  });

  test('a small corpus that truncates pages passes a build gated on warnings', async () => {
    const paragraphs = Array.from({ length: 40 }, () => '<p>One more detail about the product, in plain words.</p>').join('');
    const files = fixture(`<!doctype html><html lang="en"><head><title>Home page title</title><meta name="description" content="A home page long enough to describe the site in one line."></head><body><main><h1>Home</h1>${paragraphs}</main></body></html>`);
    /** @type {import('../../entries/index.js').Diagnostic[]} */
    const diagnostics = [];
    const writer = await onBuildDone(
      config({
        markdown: { enabled: true, alternateLink: 'never' },
        corpus: { index: { enabled: false }, full: { enabled: false }, small: { enabled: true, maxTokens: 300 } },
        validation: { onBuild: 'recommended', failOn: 'warning' },
      }),
      { dir: files.dir, pages: [{ pathname: '/' }], logger },
      environment(files.root, undefined, diagnostics),
    );

    expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'small-corpus-truncated', severity: 'info' }));
    expect(() => writer.commit()).not.toThrow();
  });

  test('accepts page replacements when Astro has no configured site', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config();
    let transformed = false;
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'site-less-transform',
          apiVersion: 1,
          setup(api) {
            api.on('page:transform', ({ value }) => {
              transformed = true;
              return {
                action: 'replace',
                value: {
                  ...value,
                  title: 'Site-less replacement',
                  metadata: { ...value.metadata, title: 'Site-less replacement' },
                },
              };
            });
          },
        },
      ],
    });
    const env = environment(files.root, dispatcher);
    env.siteUrl = '';

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
    writer.commit();

    expect(transformed).toBe(true);
    expect(env.diagnostics).not.toContainEqual(
      expect.objectContaining({
        code: 'plugin-invalid-replacement',
      }),
    );
  });

  test('reserves runtime corpora and removes an exactly replaced public copy', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const publicRoot = join(files.root, 'public');
    mkdirSync(publicRoot);
    writeFileSync(join(publicRoot, 'llms.txt'), 'public corpus');
    writeFileSync(join(files.dist, 'llms.txt'), 'copied public corpus');
    const resolved = config({
      artifacts: { replace: ['/llms.txt'] },
      corpus: { index: { enabled: true }, full: { enabled: false } },
    });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
    });
    const env = environment(files.root, dispatcher);
    env.runtimeCorpora = true;
    env.publicDir = pathToFileURL(`${publicRoot}/`);

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
    writer.commit();

    expect(existsSync(join(files.dist, 'llms.txt'))).toBe(false);
    expect(readFileSync(join(publicRoot, 'llms.txt'), 'utf8')).toBe('public corpus');
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'ownership-v1.json'), 'utf8'));
    expect(manifest.artifacts).toContainEqual(
      expect.objectContaining({
        pathname: '/llms.txt',
        status: 'runtime',
        replacedOwners: [{ kind: 'public-file' }],
      }),
    );
  });

  test('infers build breadcrumbs from complete authored catalog ancestry', async () => {
    const pageHtml = (title) => `<!doctype html><html><head><title>${title}</title></head><body><main>${title}</main></body></html>`;
    const files = fixture(pageHtml('Home'));
    mkdirSync(join(files.dist, 'guides', 'install'), { recursive: true });
    writeFileSync(join(files.dist, 'guides', 'index.html'), pageHtml('Guides'));
    writeFileSync(join(files.dist, 'guides', 'install', 'index.html'), pageHtml('Install'));
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
    });
    const env = environment(files.root, dispatcher);
    env.resolvedRoutePaths = new Set(['/', '/guides', '/guides/install']);
    env.catalogModules = [
      {
        module: './catalog.js',
        specifier: 'file:///catalog.js',
        namespace: {
          listPages: () => [
            { pathname: '/', title: 'Catalog home' },
            { pathname: '/guides', title: 'Catalog guides' },
            { pathname: '/guides/install', title: 'Catalog install' },
          ],
        },
      },
    ];

    const writer = await onBuildDone(
      resolved,
      {
        dir: files.dir,
        pages: [{ pathname: '/' }, { pathname: '/guides' }, { pathname: '/guides/install' }],
        logger,
      },
      env,
    );
    writer.commit();

    const output = readFileSync(join(files.dist, 'guides', 'install', 'index.html'), 'utf8');
    expect(output).toContain('BreadcrumbList');
    expect(output).toContain('"name":"Catalog home"');
    expect(output).toContain('"name":"Catalog guides"');
    expect(output).toContain('"name":"Catalog install"');
  });

  test('runs all stages in order and commits validated replacements atomically', async () => {
    const marker = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{"description":"Explicit description"}</script>';
    const files = fixture(`<!doctype html><html><head><title>Original</title>${marker}</head><body><main>Body</main></body></html>`);
    const stages = [];
    const frozen = [];
    const pluginPath = join(files.dist, 'plugin.txt');
    const resolved = config();
    const plugin = {
      name: 'pipeline-test',
      apiVersion: 1,
      setup(api) {
        api.claimArtifact({ id: 'plugin-output', pathname: '/plugin.txt', replace: true });
        api.on('page:discovered', ({ value }) => {
          stages.push('page:discovered');
          frozen.push(Object.isFrozen(value));
        });
        api.on('page:extract', ({ value }) => {
          stages.push('page:extract');
          frozen.push(Object.isFrozen(value), Object.isFrozen(value.representations));
          return {
            action: 'replace',
            value: {
              ...value,
              representations: { ...value.representations, markdown: '# Hooked' },
              source: { kind: 'custom', path: '/virtual/source' },
            },
          };
        });
        api.on('page:transform', ({ value }) => {
          stages.push('page:transform');
          frozen.push(Object.isFrozen(value));
          expect(value.source).toEqual({ kind: 'custom', path: '/virtual/source' });
          expect(value.markdown).toBe('# Hooked');
        });
        api.on('page:metadata', ({ value }) => {
          stages.push('page:metadata');
          return { action: 'replace', value: { ...value, title: 'Hooked title' } };
        });
        api.on('graph:build', ({ value }) => {
          stages.push('graph:build');
          expect(value.html).toContain('data-astro-aeo-graph');
          expect(value.page.metadata.title).toBe('Hooked title');
        });
        api.on('artifact:generate', ({ value }) => {
          stages.push('artifact:generate');
          return {
            action: 'replace',
            value: {
              ...value,
              representation: { body: 'generated', contentType: 'text/plain; charset=utf-8' },
            },
          };
        });
        api.on('artifact:validate', ({ value }) => {
          stages.push('artifact:validate');
          expect(value.claim.replace).toBe(true);
          return {
            action: 'replace',
            value: {
              ...value,
              representation: { ...value.representation, body: `${value.representation.body}:validated` },
            },
          };
        });
        api.on('build:complete', () => {
          stages.push('build:complete');
          expect(existsSync(pluginPath)).toBe(false);
        });
      },
    };
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [plugin],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    expect(stages).toEqual(['page:discovered', 'page:extract', 'page:transform', 'page:metadata', 'graph:build', 'artifact:generate', 'artifact:validate', 'build:complete']);
    expect(frozen.every(Boolean)).toBe(true);
    expect(existsSync(pluginPath)).toBe(false);

    const lateHtml = readFileSync(join(files.dist, 'index.html'), 'utf8').replace('</head>', '<meta name="later-integration" content="preserved"></head>');
    writeFileSync(join(files.dist, 'index.html'), lateHtml);
    writer.commit();
    expect(readFileSync(pluginPath, 'utf8')).toBe('generated:validated');
    const html = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(html).not.toContain('data-astro-aeo-head');
    expect(html).toContain('data-astro-aeo-graph');
    expect(html).toContain('Hooked title');
    expect(html).toContain('name="later-integration" content="preserved"');
  });

  test('reconciles managed-only graph replacements without rewriting authored JSON-LD', async () => {
    const authoredScript = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Person","@id":"#author","name":"Authored"}</script>';
    const files = fixture(`<!doctype html><html><head><title>Home</title>${authoredScript}</head><body><main>Home</main></body></html>`);
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'managed-replacement',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                graph: createGraph([
                  {
                    '@id': 'https://example.test/#replacement',
                    '@type': 'Thing',
                    name: 'Managed replacement',
                  },
                ]),
              },
            }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    writer.commit();

    const output = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(output).toContain(authoredScript);
    expect(output).toContain('data-astro-aeo-graph');
    expect(output).toContain('Managed replacement');
    expect(output.match(/"name":"Authored"/g)).toHaveLength(1);
  });

  test('retains authored normalization for graph hooks when automatic injection is disabled', async () => {
    const authoredScript = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Person","@id":"#author","name":"Authored"}</script>';
    const files = fixture(`<!doctype html><html><head><title>Home</title>${authoredScript}</head><body><main>Home</main></body></html>`);
    const resolved = config({ schema: { autoInject: false } });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'managed-without-auto-injection',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                graph: createGraph([
                  {
                    '@id': 'https://example.test/#managed',
                    '@type': 'Thing',
                    name: 'Managed opt-in',
                  },
                ]),
              },
            }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    writer.commit();

    const output = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(output).toContain(authoredScript);
    expect(output).toContain('Managed opt-in');
    expect(output.match(/"name":"Authored"/g)).toHaveLength(1);
  });

  test('reconciles managed intent against authored JSON-LD added before commit', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'managed-before-late-authored',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                html: value.html.replace('</body>', '<p data-plugin>Preserved plugin edit</p></body>'),
                graph: createGraph([
                  {
                    '@id': 'https://example.test/#managed-late',
                    '@type': 'Thing',
                    name: 'Managed late',
                  },
                ]),
              },
            }));
          },
        },
      ],
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    const htmlPath = join(files.dist, 'index.html');
    const authoredScript = '<script type="application/ld+json">{"@context":"https://schema.org","@id":"#late-author","@type":"Person","name":"Late authored"}</script>';
    writeFileSync(htmlPath, readFileSync(htmlPath, 'utf8').replace('</head>', `${authoredScript}<meta name="later" content="preserved"></head>`));

    writer.commit();

    const output = readFileSync(htmlPath, 'utf8');
    expect(output).toContain(authoredScript);
    expect(output).toContain('Managed late');
    expect(output).toContain('data-plugin');
    expect(output).toContain('name="later" content="preserved"');
    expect(output.match(/"name":"Late authored"/g)).toHaveLength(1);
  });

  test('does not turn an HTML-only hook into a graph replacement after late authored JSON-LD', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'html-only',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                html: value.html.replace('</body>', '<p data-plugin>Preserved HTML</p></body>'),
              },
            }));
          },
        },
      ],
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    const htmlPath = join(files.dist, 'index.html');
    const authoredScript = '<script type="application/ld+json">{"@context":"https://schema.org","@id":"https://example.test/#webpage","@type":"WebPage","url":"https://example.test/","name":"Home"}</script>';
    writeFileSync(htmlPath, readFileSync(htmlPath, 'utf8').replace('</head>', `${authoredScript}</head>`));

    writer.commit();

    const output = readFileSync(htmlPath, 'utf8');
    expect(output).toContain(authoredScript);
    expect(output).toContain('<p data-plugin>Preserved HTML</p>');
    expect(output.match(/"@type":"WebPage"/g)).toHaveLength(1);
  });

  test('retains inspect-only authored diagnostics for build graph hooks', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title><script type="application/ld+json">{"@type":"Thing",}</script></head><body><main>Home</main></body></html>');
    const diagnostics = [];
    const resolved = config({ schema: { autoInject: false, corpus: { enabled: false } } });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'inspect-authored',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', () => ({ action: 'keep' }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    writer.commit();

    expect(diagnostics.filter(({ code }) => code === 'authored-jsonld-malformed')).toHaveLength(1);
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'diagnostics-v1.json'), 'utf8'));
    expect(manifest.pages[0].diagnostics.filter(({ code }) => code === 'authored-jsonld-malformed')).toHaveLength(1);
  });

  // Pins the semantic diagnostics dedupe: two plugins whose names sanitize to the same
  // message differ only in `details`, which the build keys on like request time
  // (`dedupes runtime graph diagnostics on details too` in serve.test.js), so both stay.
  test('dedupes graph hook diagnostics on details too', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const diagnostics = [];
    const resolved = config({ schema: { autoInject: false, corpus: { enabled: false } } });
    /** @param {string} name */
    const twin = (name) => ({
      name,
      apiVersion: /** @type {const} */ (1),
      /** @param {any} api */
      setup(api) {
        api.on('graph:build', () => ({
          action: 'keep',
          diagnostics: [
            { code: 'twin', severity: 'info', message: 'payload' },
            { code: 'twin', severity: 'warning', message: 'payload' },
          ],
        }));
      },
    });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [twin('twin one'), twin('twin-one')],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    writer.commit();

    expect(diagnostics.filter(({ code }) => code === 'twin')).toEqual([
      { version: 1, code: 'twin', severity: 'info', message: 'Plugin "twin-one" reported twin during graph:build.', pathname: '/', details: { plugin: 'twin one', stage: 'graph:build' } },
      { version: 1, code: 'twin', severity: 'warning', message: 'Plugin "twin-one" reported twin during graph:build.', pathname: '/', details: { plugin: 'twin one', stage: 'graph:build' } },
      { version: 1, code: 'twin', severity: 'info', message: 'Plugin "twin-one" reported twin during graph:build.', pathname: '/', details: { plugin: 'twin-one', stage: 'graph:build' } },
      { version: 1, code: 'twin', severity: 'warning', message: 'Plugin "twin-one" reported twin during graph:build.', pathname: '/', details: { plugin: 'twin-one', stage: 'graph:build' } },
    ]);
  });

  test('keeps two graph findings that differ only by pointer', async () => {
    const jsonld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', '@id': '#article', headline: 'Home', author: { '@id': '#missing1' }, publisher: { '@id': '#missing2' } });
    const files = fixture(`<!doctype html><html><head><title>Home</title><script type="application/ld+json">${jsonld}</script></head><body><main>Home</main></body></html>`);
    const diagnostics = [];
    const resolved = config({ schema: { corpus: { enabled: false } } });
    const dispatcher = await createPluginDispatcher({ command: 'build', internalPlugins: [createSemanticPlugin(resolved)] });

    await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));

    const unresolved = diagnostics.filter(({ code }) => code === 'schema.unresolved-reference');
    expect(unresolved).toHaveLength(2);
    expect(new Set(unresolved.map(({ details }) => details?.pointer))).toEqual(new Set(['/entries/0/entity/author/@id', '/entries/0/entity/publisher/@id']));
  });

  test('fails closed when late semantic facts would stale a static schema corpus', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const diagnostics = [];
    const resolved = config({ schema: { corpus: { enabled: true } } });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [],
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    const htmlPath = join(files.dist, 'index.html');
    const latePerson = '<script type="application/ld+json">{"@context":"https://schema.org","@id":"#late-person","@type":"Person","name":"Late Person"}</script>';
    writeFileSync(htmlPath, readFileSync(htmlPath, 'utf8').replace('</head>', `${latePerson}</head>`));

    expect(() => writer.commit()).toThrow(/semantic replacement could not be reconciled safely/);

    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'schema-corpus-late-semantic-change',
          severity: 'error',
          pathname: '/',
        }),
        expect.objectContaining({ code: 'artifact-commit-failed', severity: 'error' }),
      ]),
    );
    expect(existsSync(join(files.dist, 'schema', 'graph.jsonld'))).toBe(false);
    expect(existsSync(join(files.dist, 'schema', 'schema-map.xml'))).toBe(false);
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'diagnostics-v1.json'), 'utf8'));
    expect(manifest.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'schema-corpus-late-semantic-change' }), expect.objectContaining({ code: 'artifact-commit-failed' })]));
  });

  test('derives managed output from a normalized-only graph replacement', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'normalized-replacement',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                normalizedGraph: createGraph([
                  ...value.normalizedGraph.entries,
                  {
                    '@id': 'https://example.test/#faq',
                    '@type': 'FAQPage',
                    name: 'Managed from normalized',
                  },
                ]),
              },
            }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    writer.commit();

    const output = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(output).toContain('data-astro-aeo-graph');
    expect(output).toContain('Managed from normalized');
  });

  test('rebases a normalized-only delta onto authored facts added before commit', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'normalized-delta',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                normalizedGraph: createGraph([
                  ...value.normalizedGraph.entries,
                  {
                    '@id': 'https://example.test/#faq-late',
                    '@type': 'FAQPage',
                    name: 'Rebased FAQ',
                  },
                ]),
              },
            }));
          },
        },
      ],
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher));
    const htmlPath = join(files.dist, 'index.html');
    const authoredScript =
      '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@id":"https://example.test/#webpage","@type":"WebPage","url":"https://example.test/","name":"Home"},{"@id":"https://example.test/#late-person","@type":"Person","name":"Late Person"}]}</script>';
    writeFileSync(htmlPath, readFileSync(htmlPath, 'utf8').replace('</head>', `${authoredScript}</head>`));

    writer.commit();

    const output = readFileSync(htmlPath, 'utf8');
    expect(output).toContain(authoredScript);
    expect(output).toContain('Rebased FAQ');
    expect(output.match(/"@type":"WebPage"/g)).toHaveLength(1);
    expect(output.match(/"name":"Late Person"/g)).toHaveLength(1);
  });

  test('isolates inconsistent dual graph replacements with a sanitized diagnostic', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    const diagnostics = [];
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'inconsistent-graphs',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                graph: createGraph([
                  {
                    '@id': 'https://example.test/#secret-managed',
                    '@type': 'Thing',
                    name: 'SECRET MANAGED VALUE',
                  },
                ]),
                normalizedGraph: createGraph([
                  {
                    '@id': 'https://example.test/#different',
                    '@type': 'Thing',
                    name: 'SECRET NORMALIZED VALUE',
                  },
                ]),
              },
            }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    expect(() => writer.commit()).toThrow(/artifact validation failed/);

    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'plugin-graph-inconsistent',
        severity: 'error',
        pathname: '/',
      }),
    );
    expect(JSON.stringify(diagnostics)).not.toContain('SECRET');
    const output = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(output).not.toContain('data-astro-aeo-graph');
    expect(output).not.toContain('SECRET');
  });

  test('aborts and reports a sanitized diagnostic for an ambiguous HTML delta', async () => {
    const anchor = `<section data-repeat>${'a'.repeat(100)}</section>`;
    const inserted = '<span data-user-insertion>SECRET PLUGIN HTML</span>';
    const files = fixture(`<!doctype html><html><head><title>Repeated</title></head><body>${anchor}${anchor}</body></html>`);
    const diagnostics = [];
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'insert-at-second-anchor',
          apiVersion: 1,
          setup(api) {
            api.on('graph:build', ({ value }) => {
              const at = value.html.lastIndexOf(anchor);
              return {
                action: 'replace',
                value: {
                  ...value,
                  html: `${value.html.slice(0, at)}${inserted}${value.html.slice(at)}`,
                },
              };
            });
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    const htmlPath = join(files.dist, 'index.html');
    const laterHtml = readFileSync(htmlPath, 'utf8').replace('</head>', '<meta name="later-integration" content="preserved"></head>');
    writeFileSync(htmlPath, laterHtml);

    expect(() => writer.commit()).toThrow(/could not be reapplied safely/);

    const html = readFileSync(htmlPath, 'utf8');
    expect(html).toBe(laterHtml);
    expect(html).not.toContain(inserted);
    expect(html).toContain('name="later-integration" content="preserved"');
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'plugin-html-delta-conflict',
          severity: 'error',
          pathname: '/',
        }),
        expect.objectContaining({ code: 'artifact-commit-failed', severity: 'error' }),
      ]),
    );
    expect(JSON.stringify(diagnostics)).not.toContain('SECRET PLUGIN HTML');
  });

  test('a build-complete isolation aborts enrichment even when validation is off', async () => {
    const marker = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{}</script>';
    const original = `<!doctype html><html><head><title>Original</title>${marker}</head><body><main>Body</main></body></html>`;
    const files = fixture(original);
    const diagnostics = [];
    const resolved = config({ validation: { onBuild: 'off' } });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'stop-commit',
          apiVersion: 1,
          setup(api) {
            api.on('build:complete', () => ({ action: 'isolate' }));
          },
        },
      ],
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));

    expect(() => writer.commit()).toThrow(/artifact validation failed/);
    const html = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(html).not.toContain('data-astro-aeo-head');
    expect(html).not.toContain('data-astro-aeo-graph');
    expect(html).toContain('<title>Original</title>');
    expect(diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'plugin-build-complete-isolated', severity: 'error' })]));
  });

  test('redacts both private markers when page discovery isolates the descriptor', async () => {
    const sourceMarker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>{"markdown":"private"}</script>';
    const headMarker = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{"title":"private"}</script>';
    const files = fixture(`<!doctype html><html><head><title>Original</title>${headMarker}</head><body>${sourceMarker}<main>Body</main></body></html>`);
    const diagnostics = [];
    const resolved = config({ validation: { onBuild: 'off' } });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'isolate-discovery',
          apiVersion: 1,
          setup(api) {
            api.on('page:discovered', () => ({ action: 'isolate' }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    writer.commit();

    const html = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(html).not.toContain('data-astro-aeo-marker');
    expect(html).not.toContain('data-astro-aeo-head');
    expect(html).not.toContain('data-astro-aeo-graph');
    expect(html).toContain('<title>Original</title>');
  });

  test('malformed plugin diagnostics isolate a page when build validation is off', async () => {
    const marker = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{}</script>';
    const files = fixture(`<!doctype html><html><head><title>Original</title>${marker}</head><body><main>Body</main></body></html>`);
    const diagnostics = [];
    const resolved = config({ validation: { onBuild: 'off' } });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'bad-diagnostics',
          apiVersion: 1,
          setup(api) {
            api.on('page:metadata', () => ({ action: 'keep', diagnostics: [{ code: '', message: 'private' }] }));
          },
        },
      ],
    });

    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    writer.commit();

    const html = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(html).not.toContain('data-astro-aeo-head');
    expect(html).not.toContain('data-astro-aeo-graph');
    expect(html).toContain('<title>Original</title>');
    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'plugin-invalid-diagnostics',
        pathname: '/',
      }),
    );
    expect(JSON.stringify(diagnostics)).not.toContain('private');
  });
});

describe('catalog origins', () => {
  function catalogEnvironment(root, diagnostics, pages, i18n) {
    return {
      ...environment(root, undefined, diagnostics),
      catalogModules: [
        {
          module: 'origins',
          specifier: 'origins',
          namespace: { default: { listPages: () => pages } },
        },
      ],
      ...(i18n ? { i18n } : {}),
    };
  }

  test('keeps a descriptor on another configured domain and drops an unconfigured one', async () => {
    const files = fixture('<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>');
    mkdirSync(join(files.dist, 'fr', 'guide'), { recursive: true });
    writeFileSync(join(files.dist, 'fr', 'guide', 'index.html'), '<!doctype html><html><head><title>FR</title></head><body><main>FR</main></body></html>');
    const diagnostics = [];
    const writer = await onBuildDone(
      config(),
      { dir: files.dir, pages: [{ pathname: '/' }], logger },
      catalogEnvironment(
        files.root,
        diagnostics,
        [
          { pathname: '/fr/guide', origin: 'https://fr.example.test' },
          { pathname: '/elsewhere', origin: 'https://not-configured.example' },
        ],
        createLocaleSnapshot({ locales: ['en', 'fr'], defaultLocale: 'en', domains: { fr: 'https://fr.example.test' } }, 'https://example.test'),
      ),
    );
    expect(diagnostics.filter(({ severity }) => severity === 'error')).toEqual([]);
    writer.commit();

    expect(diagnostics.map(({ code }) => code)).toContain('catalog-unconfigured-origin');
    expect(diagnostics.find(({ code }) => code === 'catalog-unconfigured-origin')?.pathname).toBe('/elsewhere');
    expect(diagnostics.some(({ code, pathname }) => code === 'catalog-unconfigured-origin' && pathname === '/fr/guide')).toBe(false);
  });
});

describe('lock release after the artifact transaction', () => {
  const html = '<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>';

  test('records a lock-release failure in the diagnostics manifest', async () => {
    const files = fixture(html);
    vi.spyOn(privateLock, 'acquirePrivateLock').mockImplementationOnce((_path, _messages, onReleaseError) => () => onReleaseError?.(Object.assign(new Error('private filesystem details'), { code: 'EACCES' })));
    const writes = vi.spyOn(diagnosticsManifest, 'writeDiagnosticsManifest');
    const writer = await onBuildDone(config(), { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined, []));
    const before = writes.mock.calls.length;
    writer.commit();
    // Once inside the transaction, once more after the release failure joined the list.
    expect(writes.mock.calls.length - before).toBe(2);
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro/aeo-cache/diagnostics-v1.json'), 'utf8'));
    expect(manifest.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'processing-cache-lock-unavailable',
        message: expect.stringContaining('Cause: filesystem:EACCES.'),
      }),
    );
    expect(manifest.pages.map((page) => page.pathname)).toEqual(['/']);
    expect(JSON.stringify(manifest)).not.toContain('private filesystem details');
  });

  test('records an IndexNow lock-release failure in the diagnostics manifest and the log', async () => {
    const files = fixture(html);
    const acquire = realAcquirePrivateLock;
    vi.spyOn(privateLock, 'acquirePrivateLock').mockImplementation((path, messages, onReleaseError) => {
      if (!path.endsWith(join('indexnow', 'lock'))) return acquire(path, messages, onReleaseError);
      const release = acquire(path, messages, onReleaseError);
      return () => {
        release();
        onReleaseError?.(Object.assign(new Error('private filesystem details'), { code: 'EACCES' }));
      };
    });
    const warnings = [];
    const writer = await onBuildDone(config({ discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'private' } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger: { info() {}, warn: (message) => warnings.push(message) } }, environment(files.root, undefined, []));
    writer.commit();
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro/aeo-cache/diagnostics-v1.json'), 'utf8'));
    expect(manifest.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'indexnow-lock-unavailable',
        severity: 'warning',
        message: expect.stringContaining('Cause: filesystem:EACCES.'),
      }),
    );
    expect(warnings).toContainEqual(expect.stringContaining('IndexNow notification lock could not be released'));
    expect(JSON.stringify(manifest)).not.toContain('private filesystem details');
  });

  test('records a redaction failure after a validation failure in the diagnostics manifest', async () => {
    const files = fixture('<html><body><main>Public</main><script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>{"markdown":"# Private"}</script></body></html>');
    const env = environment(files.root, undefined, []);
    // Without a site the schema corpus reports an error, so the commit fails validation.
    env.siteUrl = '';
    const writer = await onBuildDone(config({ schema: { corpus: { enabled: true } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
    // The emergency redaction cannot read a page that became a directory.
    const page = join(files.dist, 'index.html');
    rmSync(page);
    mkdirSync(page);

    expect(() => writer.commit()).toThrow(/mandatory marker redactions could not be completed/u);
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro/aeo-cache/diagnostics-v1.json'), 'utf8'));
    expect(manifest.diagnostics.map(({ code }) => code)).toEqual(expect.arrayContaining(['schema-corpus-canonical-missing', 'artifact-redaction-failed']));
  });

  test('a normal build writes the manifest once in the transaction and not again at release', async () => {
    const files = fixture(html);
    const writes = vi.spyOn(diagnosticsManifest, 'writeDiagnosticsManifest');
    const writer = await onBuildDone(config(), { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined, []));
    const before = writes.mock.calls.length;
    writer.commit();
    expect(writes.mock.calls.length - before).toBe(1);
    expect(existsSync(join(files.root, '.astro/aeo-cache/processing-v1'))).toBe(true);
    expect(existsSync(join(files.root, '.astro/aeo-cache/processing-v1/lock'))).toBe(false);
  });
});

describe('a stage that throws after the redactions were staged', () => {
  const sourceMarker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>{"markdown":"# Private"}</script>';
  const headMarker = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{"title":"private"}</script>';
  const html = `<!doctype html><html><head><title>Home</title>${headMarker}</head><body>${sourceMarker}<main>Home</main></body></html>`;

  test('strips the markers on disk, releases the locks and rethrows the error', async () => {
    const files = fixture(html);
    const failure = new Error('evidence failed');
    vi.spyOn(evidence, 'stageBuildEvidence').mockImplementationOnce(() => {
      throw failure;
    });

    await expect(onBuildDone(config(), { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined, []))).rejects.toBe(failure);

    const after = readFileSync(join(files.dist, 'index.html'), 'utf8');
    expect(after).not.toContain('data-astro-aeo-marker');
    expect(after).not.toContain('data-astro-aeo-head');
    expect(after).toContain('<main>Home</main>');
    expect(existsSync(join(files.root, '.astro/aeo-cache/processing-v1/lock'))).toBe(false);
  });

  test('a failing cleanup never masks the original error', async () => {
    const files = fixture(html);
    const failure = new Error('evidence failed');
    let stageFailed = false;
    vi.spyOn(evidence, 'stageBuildEvidence').mockImplementationOnce(() => {
      stageFailed = true;
      throw failure;
    });
    // Every dist read throws once the stage has failed, so the cleanup itself fails.
    vi.spyOn(distHtml, 'createDistHtmlSource').mockImplementation((options) => {
      const source = realCreateDistHtmlSource(options);
      return {
        ...source,
        read(pathname) {
          if (stageFailed) throw new Error('cleanup failed');
          return source.read(pathname);
        },
      };
    });
    const warnings = [];
    const diagnostics = [];

    try {
      await expect(onBuildDone(config(), { dir: files.dir, pages: [{ pathname: '/' }], logger: { info() {}, warn: (message) => warnings.push(message) } }, environment(files.root, undefined, diagnostics))).rejects.toBe(failure);
    } finally {
      // restoreAllMocks leaves a module spy's implementation in place.
      distHtml.createDistHtmlSource.mockReset();
    }
    expect(warnings).toContainEqual(expect.stringContaining('could not remove'));
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'artifact-redaction-failed', severity: 'error' }));
    expect(existsSync(join(files.root, '.astro/aeo-cache/processing-v1/lock'))).toBe(false);
  });
});

// Pins taken before `onBuildDoneLocked` was split into stages: the writer boundary,
// the private state of the all-stages fixture, and the diagnostics and log lines no
// other test names.
describe('build stage order', () => {
  const html = '<!doctype html><html><head><title>Home</title></head><body><main>Home</main></body></html>';
  const unconfiguredOrigin = {
    module: 'origins',
    specifier: 'origins',
    namespace: { default: { listPages: () => [{ pathname: '/elsewhere', origin: 'https://not-configured.example' }] } },
  };

  test('only diagnostics added after the artifact writer exists block an artifacts build', async () => {
    const build = async (lateWarning) => {
      const files = fixture(html);
      const diagnostics = [];
      const resolved = config({ validation: { onBuild: 'artifacts', failOn: 'warning' } });
      const dispatcher = await createPluginDispatcher({
        command: 'build',
        internalPlugins: [createSemanticPlugin(resolved)],
        plugins: lateWarning
          ? [
              {
                name: 'late-warning',
                apiVersion: 1,
                setup(api) {
                  api.on('graph:build', () => ({
                    action: 'keep',
                    diagnostics: [{ code: 'late-warning', severity: 'warning', message: 'payload' }],
                  }));
                },
              },
            ]
          : [],
      });
      const env = { ...environment(files.root, dispatcher, diagnostics), catalogModules: [unconfiguredOrigin] };
      const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
      return { diagnostics, commit: () => writer.commit() };
    };

    // The catalog warning is pushed before the writer exists, so it never blocks.
    const early = await build(false);
    expect(early.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'catalog-unconfigured-origin',
        severity: 'warning',
      }),
    );
    expect(early.commit).not.toThrow();

    // A semantic-stage warning is pushed after it, so it is the one blocking finding.
    const late = await build(true);
    expect(late.diagnostics.map(({ code }) => code)).toEqual(expect.arrayContaining(['catalog-unconfigured-origin', 'late-warning']));
    expect(late.commit).toThrow('astro-aeo: artifact validation failed with 1 blocking diagnostic(s).');
  });

  test('records the private state of the all-stages fixture in order', async () => {
    const marker = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{"description":"Explicit description"}</script>';
    const files = fixture(`<!doctype html><html><head><title>Original</title>${marker}</head><body><main>Body</main></body></html>`);
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'pipeline-test',
          apiVersion: 1,
          setup(api) {
            api.claimArtifact({ id: 'plugin-output', pathname: '/plugin.txt', replace: true });
            api.on('page:discovered', () => {});
            api.on('page:extract', ({ value }) => ({
              action: 'replace',
              value: {
                ...value,
                representations: { ...value.representations, markdown: '# Hooked' },
                source: { kind: 'custom', path: '/virtual/source' },
              },
            }));
            api.on('page:transform', () => {});
            api.on('page:metadata', ({ value }) => ({ action: 'replace', value: { ...value, title: 'Hooked title' } }));
            api.on('graph:build', () => {});
            api.on('artifact:generate', ({ value }) => ({
              action: 'replace',
              value: { ...value, representation: { body: 'generated', contentType: 'text/plain; charset=utf-8' } },
            }));
            api.on('artifact:validate', ({ value }) => ({
              action: 'replace',
              value: { ...value, representation: { ...value.representation, body: `${value.representation.body}:validated` } },
            }));
            api.on('build:complete', () => {});
          },
        },
      ],
    });
    const diagnostics = [];
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    writer.commit();

    const read = (name) =>
      readFileSync(join(files.root, '.astro', 'aeo-cache', name), 'utf8')
        .replaceAll(files.root, '<root>')
        .replace(/"generatedAt": "[^"]+"/gu, '"generatedAt": "<time>"');
    expect({
      diagnostics: JSON.parse(read('diagnostics-v1.json')),
      trace: JSON.parse(read('trace-v1.json')),
      deployment: JSON.parse(read('deployment-v1.json')),
    }).toMatchInlineSnapshot(`
      {
        "deployment": {
          "adapter": null,
          "base": "/",
          "buildFormat": "directory",
          "edgeProvider": null,
          "negotiation": "off",
          "output": "static",
          "ownershipDigest": "sha256:0f5486503d595df0f74844e5733980d6111ff9d86d12661ec2b59a3c499f3350",
          "trailingSlash": "never",
          "version": 1,
        },
        "diagnostics": {
          "diagnostics": [],
          "generatedAt": "<time>",
          "pages": [
            {
              "diagnostics": [],
              "extraction": {
                "inputCharacters": 200,
                "keptHtmlBlocks": 0,
                "outputCharacters": 4,
                "removedNodes": 0,
                "selectedNodes": 1,
                "strategy": "main",
              },
              "pathname": "/",
              "source": "rendered",
              "sourcePath": "/virtual/source",
            },
          ],
          "version": 1,
        },
        "trace": {
          "artifacts": [
            {
              "action": "generated",
              "pathname": "/plugin.txt",
            },
          ],
          "buildDigest": "sha256:3590475310e728d87fc27976c496c8977166ae4221bfa06fc433dde4e327a27c",
          "cacheReasons": {
            "key-missing": 3,
          },
          "diagnostics": {},
          "inventoryComplete": true,
          "pages": [
            {
              "diagnostics": {},
              "graphEntities": 2,
              "graphProvenance": {
                "inference": 2,
              },
              "htmlTransforms": [
                "semantic-head",
                "private-marker-redaction",
              ],
              "pathname": "/",
              "renderer": null,
              "source": null,
            },
          ],
          "stages": [
            {
              "outcome": "miss",
              "pathname": "/",
              "stage": "graph-baseline",
            },
            {
              "outcome": "bypass",
              "pathname": "/",
              "stage": "graph:build",
            },
            {
              "outcome": "replaced",
              "pathname": "/",
              "stage": "graph:build:action",
            },
            {
              "outcome": "miss",
              "pathname": "/",
              "stage": "normalization",
            },
            {
              "outcome": "bypass",
              "pathname": "/",
              "stage": "page:discovered",
            },
            {
              "outcome": "kept",
              "pathname": "/",
              "stage": "page:discovered:action",
            },
            {
              "outcome": "bypass",
              "pathname": "/",
              "stage": "page:extract",
            },
            {
              "outcome": "replaced",
              "pathname": "/",
              "stage": "page:extract:action",
            },
            {
              "outcome": "bypass",
              "pathname": "/",
              "stage": "page:metadata",
            },
            {
              "outcome": "replaced",
              "pathname": "/",
              "stage": "page:metadata:action",
            },
            {
              "outcome": "bypass",
              "pathname": "/",
              "stage": "page:transform",
            },
            {
              "outcome": "kept",
              "pathname": "/",
              "stage": "page:transform:action",
            },
          ],
          "version": 1,
        },
      }
    `);
    // trace-v1.json sorts its stages; the trace handed to the evidence stage keeps
    // the order the build observed them in.
    const traced = evidence.stageBuildEvidence.mock.calls.at(-1)[0].trace;
    expect(traced.map(({ pathname, stage, outcome }) => `${pathname} ${stage} ${outcome}`)).toMatchInlineSnapshot(`
      [
        "/ page:discovered bypass",
        "/ page:discovered:action kept",
        "/ normalization miss",
        "/ page:extract bypass",
        "/ page:extract:action replaced",
        "/ page:transform bypass",
        "/ page:transform:action kept",
        "/ page:metadata bypass",
        "/ page:metadata:action replaced",
        "/ graph-baseline miss",
        "/ graph:build bypass",
        "/ graph:build:action replaced",
      ]
    `);
  });

  test('appends diagnostics to the shared array in stage order', async () => {
    const files = fixture(html);
    const diagnostics = [];
    const resolved = config({
      i18n: { indexes: 'locale' },
      corpus: { index: { enabled: true }, full: { enabled: false } },
      site: { profile: { enabled: true, name: 'Example' } },
      validation: { onBuild: 'off' },
    });
    /** @param {string} stage */
    const report = (stage) => () => ({
      action: 'keep',
      diagnostics: [{ code: `at-${stage.replace(':', '-')}`, severity: 'info', message: 'payload' }],
    });
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'every-stage',
          apiVersion: 1,
          setup(api) {
            api.claimArtifact({ id: 'silent', pathname: '/silent.txt' });
            for (const stage of ['page:discovered', 'page:extract', 'page:transform', 'page:metadata', 'graph:build', 'artifact:generate', 'build:complete']) {
              api.on(stage, report(stage));
            }
          },
        },
      ],
    });
    const env = environment(files.root, dispatcher, diagnostics);
    env.catalogModules = [
      {
        module: 'catalog',
        specifier: 'catalog',
        namespace: {
          default: {
            listPages: () => [{ pathname: '/.well-known/domain-profile.json' }, { pathname: '/elsewhere', origin: 'https://not-configured.example' }],
          },
        },
      },
    ];
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
    writer.commit();

    expect(diagnostics.map(({ severity, code, pathname }) => `${severity} ${code} ${pathname ?? '-'}`)).toMatchInlineSnapshot(`
        [
          "warning catalog-owned-artifact-excluded /.well-known/domain-profile.json",
          "warning catalog-unconfigured-origin /elsewhere",
          "info at-page-discovered /",
          "info at-page-extract /",
          "info at-page-transform /",
          "info at-page-metadata /",
          "info at-graph-build /",
          "error corpus-locale-required -",
          "info at-artifact-generate /silent.txt",
          "error plugin-artifact-missing /silent.txt",
          "info at-build-complete -",
        ]
      `);
    const manifest = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'diagnostics-v1.json'), 'utf8'));
    expect(manifest.diagnostics.map(({ code }) => code)).toEqual(diagnostics.map(({ code }) => code));
  });

  test('excludes a catalog page that names an artifact path Astro-AEO owns', async () => {
    const files = fixture(html);
    const diagnostics = [];
    const env = environment(files.root, undefined, diagnostics);
    env.catalogModules = [
      {
        module: 'owned',
        specifier: 'owned',
        namespace: { default: { listPages: () => [{ pathname: '/.well-known/domain-profile.json' }] } },
      },
    ];
    const writer = await onBuildDone(config({ site: { profile: { enabled: true } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);
    writer.commit();

    expect(diagnostics.filter(({ code }) => code === 'catalog-owned-artifact-excluded')).toEqual([
      {
        version: 1,
        code: 'catalog-owned-artifact-excluded',
        severity: 'warning',
        message: 'Catalog page /.well-known/domain-profile.json was excluded because Astro-AEO owns that artifact path.',
        pathname: '/.well-known/domain-profile.json',
      },
    ]);
  });

  test('requires a stable site URL for the static schema corpus', async () => {
    const files = fixture(html);
    const diagnostics = [];
    const env = environment(files.root, undefined, diagnostics);
    env.siteUrl = '';
    const writer = await onBuildDone(config({ schema: { corpus: { enabled: true } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);

    expect(diagnostics.filter(({ code }) => code === 'schema-corpus-canonical-missing')).toEqual([
      {
        version: 1,
        code: 'schema-corpus-canonical-missing',
        severity: 'error',
        message: 'The schema corpus requires a configured stable Astro site URL.',
      },
    ]);
    expect(() => writer.commit()).toThrow(/artifact validation failed/u);
    expect(existsSync(join(files.dist, 'schema', 'graph.jsonld'))).toBe(false);
  });

  // validateGraph gives every finding a string code, and no real input was found that
  // makes renderSchemaCorpus throw anything but a SchemaGraphError, so both fallbacks
  // are reached through an injected throw.
  test('reports an invalid schema corpus in both of its fallback shapes', async () => {
    const build = async (error) => {
      const files = fixture(html);
      const diagnostics = [];
      const resolved = config({ schema: { corpus: { enabled: true } } });
      const dispatcher = await createPluginDispatcher({
        command: 'build',
        internalPlugins: [createSemanticPlugin(resolved)],
      });
      vi.spyOn(schemaCorpus, 'renderSchemaCorpus').mockImplementationOnce(() => {
        throw error;
      });
      const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
      expect(() => writer.commit()).toThrow(/artifact validation failed/u);
      expect(existsSync(join(files.dist, 'schema', 'graph.jsonld'))).toBe(false);
      return diagnostics.filter(({ code }) => code.startsWith('schema-corpus') || code === 'finding-code');
    };

    expect(
      await build(
        Object.assign(new Error('private'), {
          result: {
            findings: [
              { severity: 'fatal', message: 42 },
              { code: 'finding-code', severity: 'warning', message: 'Finding message.' },
            ],
          },
        }),
      ),
    ).toEqual([
      {
        version: 1,
        code: 'schema-corpus-invalid',
        severity: 'error',
        message: 'The semantic corpus pair failed cross-page validation and was omitted.',
      },
      { version: 1, code: 'finding-code', severity: 'warning', message: 'Finding message.' },
    ]);
    expect(await build(new TypeError('private'))).toEqual([
      {
        version: 1,
        code: 'schema-corpus-invalid',
        severity: 'error',
        message: 'The semantic corpus pair failed cross-page validation and was omitted.',
      },
    ]);
  });

  test("keeps a cross-page finding's pointer but never its entity", async () => {
    const files = fixture(html);
    const diagnostics = [];
    const resolved = config({ schema: { corpus: { enabled: true } } });
    const dispatcher = await createPluginDispatcher({ command: 'build', internalPlugins: [createSemanticPlugin(resolved)] });
    const message = 'Conflicting scalar graph values must be reconciled by their producer';
    vi.spyOn(schemaCorpus, 'renderSchemaCorpus').mockImplementationOnce(() => {
      throw Object.assign(new Error('private'), { result: { findings: [{ code: 'schema.scalar-conflict', severity: 'error', message, entityId: 'https://example.test/#org', pointer: '/name' }] } });
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));
    expect(() => writer.commit()).toThrow(/artifact validation failed/u);

    const conflicts = diagnostics.filter(({ code }) => code === 'schema.scalar-conflict');
    expect(conflicts).toEqual([{ version: 1, code: 'schema.scalar-conflict', severity: 'error', message, details: { pointer: '/name' } }]);
    expect(JSON.stringify(diagnostics)).not.toContain('#org');
  });

  // Each page is valid alone; joined at site scope the two names for one entity
  // conflict. The finding names the page whose value conflicted with the first.
  test.each([
    ['written', true],
    ['validated only', false],
  ])('names the page of a cross-page scalar conflict when the schema corpus is %s', async (_name, enabled) => {
    /** @param {string} name */
    const page = (name) => `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', '@id': 'https://example.test/#org', name })}</script></head><body><main>${name}</main></body></html>`;
    const files = fixture(page('Zeta Org'));
    mkdirSync(join(files.dist, 'about'), { recursive: true });
    writeFileSync(join(files.dist, 'about', 'index.html'), page('Alpha Org'));
    const diagnostics = [];
    const resolved = config({ schema: { corpus: { enabled } } });
    const dispatcher = await createPluginDispatcher({ command: 'build', internalPlugins: [createSemanticPlugin(resolved)] });
    const env = environment(files.root, dispatcher, diagnostics);
    env.resolvedRoutePaths = new Set(['/', '/about']);

    await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }, { pathname: '/about' }], logger }, env);

    expect(diagnostics.filter(({ code }) => code === 'schema.scalar-conflict')).toEqual([{ version: 1, code: 'schema.scalar-conflict', severity: 'error', message: 'Conflicting scalar graph values must be reconciled by their producer', pathname: '/', details: { pointer: '/name' } }]);
    expect(JSON.stringify(diagnostics)).not.toContain('#org');
  });

  test('reports a plugin artifact claim that produced no representation', async () => {
    const files = fixture(html);
    const diagnostics = [];
    const resolved = config();
    const dispatcher = await createPluginDispatcher({
      command: 'build',
      internalPlugins: [createSemanticPlugin(resolved)],
      plugins: [
        {
          name: 'silent-claim',
          apiVersion: 1,
          setup(api) {
            api.claimArtifact({ id: 'silent', pathname: '/silent.txt' });
          },
        },
      ],
    });
    const writer = await onBuildDone(resolved, { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, dispatcher, diagnostics));

    expect(diagnostics.filter(({ code }) => code === 'plugin-artifact-missing')).toEqual([
      {
        version: 1,
        code: 'plugin-artifact-missing',
        severity: 'error',
        message: 'Plugin "silent-claim" did not produce a valid representation for its declared artifact.',
        pathname: '/silent.txt',
      },
    ]);
    expect(() => writer.commit()).toThrow(/artifact validation failed/u);
    expect(existsSync(join(files.dist, 'silent.txt'))).toBe(false);
  });

  test('requires a public HTTPS site before staging IndexNow state', async () => {
    const files = fixture(html);
    const diagnostics = [];
    const env = environment(files.root, undefined, diagnostics);
    env.siteUrl = 'http://example.test';
    const writer = await onBuildDone(config({ discovery: { sitemap: { mode: 'disabled' }, indexNow: { enabled: true, state: 'private' } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, env);

    expect(diagnostics.filter(({ code }) => code.startsWith('indexnow-'))).toEqual([
      {
        version: 1,
        code: 'indexnow-site-required',
        severity: 'error',
        message: 'IndexNow requires Astro site to be a public HTTPS origin.',
      },
    ]);
    // A mandatory code: it blocks even though validation was left at its default.
    expect(() => writer.commit()).toThrow(/artifact validation failed/u);
    expect(existsSync(join(files.root, '.astro', 'aeo-cache', 'indexnow', 'pending-v1.json'))).toBe(false);
  });

  test('excludes pages without a concrete locale when locale indexes are required', async () => {
    const files = fixture(html);
    const diagnostics = [];
    const writer = await onBuildDone(config({ i18n: { indexes: 'locale' }, corpus: { index: { enabled: true }, full: { enabled: false } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger }, environment(files.root, undefined, diagnostics));

    // Only the build-done finding: the excluded page never reaches the corpus
    // planner, which words its own `corpus-locale-required` differently.
    expect(diagnostics.filter(({ code }) => code === 'corpus-locale-required')).toEqual([
      {
        version: 1,
        code: 'corpus-locale-required',
        severity: 'error',
        message: 'i18n.indexes "locale" requires every corpus page to resolve to a concrete locale.',
      },
    ]);
    expect(() => writer.commit()).toThrow(/artifact validation failed/u);
  });

  test('uses the single observed language as the default for pages without one', async () => {
    const files = fixture('<!doctype html><html lang="en"><head><title>Home</title></head><body><main>Home</main></body></html>');
    mkdirSync(join(files.dist, 'other'), { recursive: true });
    writeFileSync(join(files.dist, 'other', 'index.html'), html);
    const diagnostics = [];
    const env = environment(files.root, undefined, diagnostics);
    env.resolvedRoutePaths = new Set(['/', '/other']);
    const writer = await onBuildDone(config({ i18n: { indexes: 'locale' }, corpus: { index: { enabled: true }, full: { enabled: false } } }), { dir: files.dir, pages: [{ pathname: '/' }, { pathname: '/other' }], logger }, env);
    writer.commit();

    expect(diagnostics.filter(({ code }) => code === 'corpus-locale-required')).toEqual([]);
    const pages = JSON.parse(readFileSync(join(files.root, '.astro', 'aeo-cache', 'pages-v1.json'), 'utf8')).pages;
    expect(pages.map(({ pathname, locale }) => ({ pathname, locale }))).toEqual([
      { pathname: '/', locale: 'en' },
      { pathname: '/other', locale: 'en' },
    ]);
  });

  test('logs catalog pages, the domain profile and marker removal in order', async () => {
    const sourceMarker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>{"markdown":"# Private"}</script>';
    const files = fixture(`<!doctype html><html><head><title>Home</title></head><body>${sourceMarker}<main>Home</main></body></html>`);
    const infos = [];
    const env = environment(files.root, undefined, []);
    env.catalogModules = [
      {
        module: 'catalog',
        specifier: 'catalog',
        namespace: { default: { listPages: () => [{ pathname: '/', title: 'Catalog home' }] } },
      },
    ];
    const writer = await onBuildDone(config({ site: { profile: { enabled: true, name: 'Example' } } }), { dir: files.dir, pages: [{ pathname: '/' }], logger: { info: (message) => infos.push(message), warn() {} } }, env);
    writer.commit();

    expect(infos.map((message) => message.replace(/\d+ms collection time$/u, '<n>ms collection time'))).toEqual([
      'astro-aeo: 1 page(s) contributed by catalogs',
      'astro-aeo: emitted /.well-known/domain-profile.json',
      'astro-aeo: removed the source marker from 1 page(s)',
      'astro-aeo: processing cache 0 hit(s), 1 miss(es), <n>ms collection time',
    ]);
    expect(readFileSync(join(files.dist, 'index.html'), 'utf8')).not.toContain('data-astro-aeo-marker');
  });
});
