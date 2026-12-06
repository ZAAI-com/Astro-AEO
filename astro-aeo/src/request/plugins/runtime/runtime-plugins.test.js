import { describe, expect, test, vi } from 'vitest';
import { createRuntimePluginPageHandles, loadRuntimePlugins, runtimePluginArtifactFor, serveRuntimePluginArtifact } from './runtime-plugins.js';

function loader(overrides = {}) {
  const claim = { id: 'feed', pathname: '/feed.txt' };
  return {
    name: 'feed',
    module: './feed-runtime.js',
    options: { label: 'Answers' },
    stages: ['artifact:generate', 'artifact:validate'],
    claims: [claim],
    load: async () => ({
      name: 'feed',
      apiVersion: 1,
      setup(api) {
        api.claimArtifact(claim);
        api.on('artifact:generate', async ({ value, pages }) => {
          const page = await pages[0].read();
          return {
            action: 'replace',
            value: {
              claim: value.claim,
              representation: {
                body: `${api.options.label}: ${page.metadata.title}\n`,
                contentType: 'text/plain; charset=utf-8',
              },
            },
          };
        });
        api.on('artifact:validate', () => ({ action: 'keep' }));
      },
    }),
    ...overrides,
  };
}

describe('runtime plugin artifacts', () => {
  test('uses exact claims and respects external ownership unless replacement is explicit', () => {
    const ordinary = loader();
    expect(runtimePluginArtifactFor('/other.txt', [ordinary])).toBeNull();
    expect(runtimePluginArtifactFor('/feed.txt', [ordinary], { projectOwned: true })).toBeNull();

    const replacing = loader({ claims: [{ id: 'feed', pathname: '/feed.txt', replace: true }] });
    expect(runtimePluginArtifactFor('/feed.txt', [replacing], { projectOwned: true })).toMatchObject({ plugin: 'feed', claim: { replace: true }, conflict: false });
  });

  test('preserves replacement authorization through both artifact hooks', async () => {
    const claim = { id: 'replacing-feed', pathname: '/feed.txt', replace: true };
    const observed = [];
    const replacing = loader({
      claims: [claim],
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.claimArtifact(claim);
          api.on('artifact:generate', ({ value }) => {
            observed.push({ stage: 'generate', claim: value.claim });
            return {
              action: 'replace',
              value: {
                claim: value.claim,
                representation: { body: 'feed', contentType: 'text/plain' },
              },
            };
          });
          api.on('artifact:validate', ({ value }) => {
            observed.push({ stage: 'validate', claim: value.claim });
          });
        },
      }),
    });
    const target = runtimePluginArtifactFor('/feed.txt', [replacing]);
    const response = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt'), [replacing]);

    expect(response.status).toBe(200);
    expect(observed).toEqual([
      { stage: 'generate', claim },
      { stage: 'validate', claim },
    ]);
  });

  test('fails a representation closed when its content type has no slash, the type the build now reports', async () => {
    const claim = { id: 'feed', pathname: '/feed.txt' };
    const untyped = loader({
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.claimArtifact(claim);
          api.on('artifact:generate', ({ value }) => ({ action: 'replace', value: { claim: value.claim, representation: { body: 'feed', contentType: 'text' } } }));
          api.on('artifact:validate', () => ({ action: 'keep' }));
        },
      }),
    });
    const response = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [untyped]), new Request('https://example.com/feed.txt'), [untyped]);
    expect(response.status).toBe(500);
  });

  test('matches encoded claims to decoded runtime pathnames', () => {
    const encoded = loader({
      claims: [{ id: 'feed', pathname: '/caf%C3%A9%25.txt', replace: true }],
    });

    expect(runtimePluginArtifactFor('/café%.txt', [encoded], { projectOwned: true })).toMatchObject({
      pathname: '/caf%C3%A9%25.txt',
      plugin: 'feed',
      claim: { pathname: '/caf%C3%A9%25.txt' },
    });
  });

  test('fails duplicate generated claims closed regardless of owner or replacement', async () => {
    const target = runtimePluginArtifactFor('/feed.txt', [loader(), loader({ name: 'other' })]);
    expect(target).toMatchObject({ conflict: true });
    const response = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt'), []);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error\n');

    expect(runtimePluginArtifactFor('/feed.txt', [loader()], { coreOwned: true })).toMatchObject({ conflict: true });
  });

  test('provides frozen lazy page access and core GET, HEAD, ETag, and 304 behavior', async () => {
    const read = vi.fn(async () => ({
      id: '/guide',
      pathname: '/guide',
      metadata: { title: 'Guide', canonicalSource: 'authored' },
      source: { kind: 'cms', body: 'private source payload' },
      representations: {
        html: '<p>private rendered payload</p>',
        markdown: '# Guide',
        plainText: 'Guide',
      },
      authors: [],
      entities: [],
      directives: {
        index: true,
        includeInLlms: true,
        includeInLlmsFull: true,
        generateMarkdown: true,
      },
    }));
    const pages = createRuntimePluginPageHandles([{ pathname: '/guide' }], read);
    expect(Object.isFrozen(pages)).toBe(true);
    expect(Object.isFrozen(pages[0])).toBe(true);
    expect(pages[0].read.length).toBe(0);

    const loaded = await pages[0].read();
    expect(loaded).not.toHaveProperty('source');
    expect(loaded.representations).toEqual({ markdown: '# Guide', plainText: 'Guide' });
    expect(loaded.representations).not.toHaveProperty('html');
    expect(Object.isFrozen(loaded)).toBe(true);

    const configured = loader();
    const target = runtimePluginArtifactFor('/feed.txt', [configured]);
    const get = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt'), [configured], pages);
    expect(get.status).toBe(200);
    expect(await get.text()).toBe('Answers: Guide\n');
    expect(get.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(get.headers.get('etag')).toMatch(/^"[a-f\d]{64}"$/);

    const head = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt', { method: 'HEAD' }), [configured], pages);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(head.headers.get('etag')).toBe(get.headers.get('etag'));

    const notModified = await serveRuntimePluginArtifact(
      target,
      new Request('https://example.com/feed.txt', {
        headers: { 'if-none-match': get.headers.get('etag') },
      }),
      [configured],
      pages,
    );
    expect(notModified.status).toBe(304);
    expect(await notModified.text()).toBe('');
    expect(read).toHaveBeenCalledTimes(1);
  });

  test('passes only the declared locale fallback fields to runtime hooks', async () => {
    const [page] = createRuntimePluginPageHandles([{ pathname: '/fr/guide' }], async () => ({
      id: '/fr/guide',
      pathname: '/fr/guide',
      localeFallback: { requested: 'fr', source: 'en', secret: 'private' },
      representations: { markdown: '# Guide' },
    }));
    expect((await page.read()).localeFallback).toEqual({ requested: 'fr', source: 'en' });
  });

  test('includes catalog descriptor identity on fixed runtime handles', () => {
    const pages = createRuntimePluginPageHandles(
      [
        {
          pathname: '/guide',
          origin: 'https://fr.example.com',
          locale: 'fr',
          alternates: [{ language: 'en', url: 'https://example.com/guide/' }],
        },
        {
          pathname: '/plain',
          descriptor: {
            origin: 'https://ignored.example',
            locale: 'de',
          },
        },
      ],
      async () => null,
    );

    expect(pages[0]).toMatchObject({
      pathname: '/guide',
      origin: 'https://fr.example.com',
      locale: 'fr',
      alternates: [{ language: 'en', url: 'https://example.com/guide/' }],
    });
    expect(pages[1]).not.toHaveProperty('origin');
    expect(pages[1]).not.toHaveProperty('locale');
  });

  test('freezes exposed alternates metadata against hook tampering', () => {
    const pages = createRuntimePluginPageHandles([{ pathname: '/guide', alternates: [{ language: 'en', url: 'https://example.com/guide/' }] }], async () => null);

    expect(Object.isFrozen(pages[0].alternates)).toBe(true);
    expect(Object.isFrozen(pages[0].alternates[0])).toBe(true);
    expect(() => pages[0].alternates.push({ language: 'x', url: 'https://x.example/' })).toThrow();
    expect(() => {
      pages[0].alternates[0].language = 'x';
    }).toThrow();
  });

  test('includes the root page in fixed runtime handles', async () => {
    const read = vi.fn(async (page) => ({
      id: page.pathname,
      pathname: page.pathname,
      metadata: { title: 'Home' },
      representations: { markdown: '# Home' },
    }));
    const pages = createRuntimePluginPageHandles([{ pathname: '/' }, { pathname: '/guide' }], read);

    expect(pages.map((page) => page.pathname)).toEqual(['/', '/guide']);
    expect(await pages[0].read()).toMatchObject({ pathname: '/', metadata: { title: 'Home' } });
  });

  test.each(['/%2e%2e/secret', '/safe%2Fsecret', '/%252e%252e/secret', '/safe%252Fsecret'])('rejects unsafe encoded runtime page handle %s', (pathname) => {
    const pages = createRuntimePluginPageHandles([{ pathname: '/' }, { pathname }, { pathname: '/guide' }], async () => null);

    expect(pages.map((page) => page.pathname)).toEqual(['/', '/guide']);
  });

  test('compares runtime module names using configured trimming', async () => {
    let seenOptions;
    const trimmed = loader({
      name: ' feed ',
      options: undefined,
      stages: [],
      claims: [],
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          seenOptions = api.options;
        },
      }),
    });

    const runtime = await loadRuntimePlugins([trimmed]);
    expect(runtime.failed).not.toContain(' feed ');
    expect(seenOptions).toBeUndefined();
  });

  test('accepts a hook cache version with surrounding whitespace as the build did', async () => {
    const padded = loader({
      hookManifest: [
        { stage: 'artifact:generate', ordinal: 0, cache: { pure: true, version: 'v1' } },
        { stage: 'artifact:validate', ordinal: 0 },
      ],
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.claimArtifact({ id: 'feed', pathname: '/feed.txt' });
          api.on('artifact:generate', () => undefined, { cache: { pure: true, version: ' v1 ' } });
          api.on('artifact:validate', () => undefined);
        },
      }),
    });

    const runtime = await loadRuntimePlugins([padded]);
    expect(runtime.failed).not.toContain('feed');
  });

  test('rejects invalid runtime modules and hook failures with a generic no-store response', async () => {
    const invalid = loader({
      load: async () => ({ name: 'wrong', apiVersion: 1, setup() {} }),
    });
    const invalidResponse = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [invalid]), new Request('https://example.com/feed.txt'), [invalid]);
    expect(invalidResponse.status).toBe(500);
    expect(invalidResponse.headers.get('cache-control')).toBe('no-store');
    expect(await invalidResponse.text()).toBe('Internal Server Error\n');

    const broken = loader({
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.on('artifact:generate', () => {
            throw new Error('SECRET');
          });
          api.on('artifact:validate', () => undefined);
        },
      }),
    });
    const brokenResponse = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [broken]), new Request('https://example.com/feed.txt'), [broken]);
    expect(brokenResponse.status).toBe(500);
    expect(await brokenResponse.text()).not.toContain('SECRET');
  });

  test('requires runtime stage and claim registrations to match the build manifest', async () => {
    const mismatched = loader({
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.claimArtifact({ id: 'other', pathname: '/other.txt' });
          api.on('artifact:generate', () => undefined);
          api.on('artifact:validate', () => undefined);
        },
      }),
    });
    const response = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [mismatched]), new Request('https://example.com/feed.txt'), [mismatched]);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error\n');

    const omitted = loader({
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.on('artifact:generate', () => undefined);
          api.on('artifact:validate', () => undefined);
        },
      }),
    });
    const omittedResponse = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [omitted]), new Request('https://example.com/feed.txt'), [omitted]);
    expect(omittedResponse.status).toBe(500);
  });

  test('isolates invalid hook results without exposing plugin payloads', async () => {
    const malformed = loader({
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.on('artifact:generate', () => ({
            action: 'keep',
            diagnostics: { message: 'SECRET' },
          }));
          api.on('artifact:validate', () => undefined);
        },
      }),
    });
    const response = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [malformed]), new Request('https://example.com/feed.txt'), [malformed]);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error\n');
  });

  test('redacts valid runtime diagnostic messages while retaining lifecycle context', async () => {
    const configured = loader({
      stages: ['artifact:generate'],
      load: async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.claimArtifact({ id: 'feed', pathname: '/feed.txt' });
          api.on('artifact:generate', () => ({
            action: 'keep',
            diagnostics: [
              {
                code: 'runtime-source-warning',
                message: 'Cookie: session=SECRET <script data-astro-aeo-head>PRIVATE</script>',
              },
            ],
          }));
        },
      }),
    });
    const runtime = await loadRuntimePlugins([configured]);
    const result = await runtime.run(
      'artifact:generate',
      { value: true },
      {
        pathname: '/feed.txt',
      },
    );

    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'runtime-source-warning',
        pathname: '/feed.txt',
        message: 'Plugin "feed" reported runtime-source-warning during artifact:generate.',
      }),
    ]);
    expect(JSON.stringify(result.diagnostics)).not.toMatch(/SECRET|PRIVATE|Cookie|script/);
  });

  test('does not handle methods outside the shared GET and HEAD contract', async () => {
    const configured = loader();
    const response = await serveRuntimePluginArtifact(runtimePluginArtifactFor('/feed.txt', [configured]), new Request('https://example.com/feed.txt', { method: 'POST' }), [configured]);
    expect(response).toBeNull();
  });

  test('uses the request runtime command and keeps command-specific loader caches separate', async () => {
    const setupCommands = [];
    const commandLoader = loader({
      load: vi.fn(async () => ({
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          setupCommands.push(api.command);
          api.claimArtifact({ id: 'feed', pathname: '/feed.txt' });
          api.on('artifact:generate', ({ value }) => ({
            action: 'replace',
            value: {
              claim: value.claim,
              representation: {
                body: `${api.command}\n`,
                contentType: 'text/plain; charset=utf-8',
              },
            },
          }));
          api.on('artifact:validate', () => undefined);
        },
      })),
    });
    const loaders = [commandLoader];
    const target = runtimePluginArtifactFor('/feed.txt', loaders);

    const preview = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt'), loaders, [], 'preview');
    const repeatedPreview = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt'), loaders, [], 'preview');
    const development = await serveRuntimePluginArtifact(target, new Request('https://example.com/feed.txt'), loaders, [], 'dev');

    expect(await preview.text()).toBe('preview\n');
    expect(await repeatedPreview.text()).toBe('preview\n');
    expect(await development.text()).toBe('dev\n');
    expect(setupCommands).toEqual(['preview', 'dev']);
    expect(commandLoader.load).toHaveBeenCalledTimes(2);
  });
});

// Pins the sanitized diagnostic shape, key order included, and the pipeline input
// rules, so sharing these helpers with the build dispatcher stays neutral.
describe('runtime plugin diagnostic sanitizing', () => {
  const reported = [
    { code: 'Bad Code!', severity: 'info', message: 'SECRET' },
    { code: 'x'.repeat(90), message: 'payload' },
    { code: '***', severity: 'error', message: 'payload', pathname: '/ignored', sourcePath: '/ignored', details: { leak: 1 } },
  ];

  /** @param {string} name @param {(api: any) => void} setup */
  function stageLoader(name, setup) {
    return {
      name,
      module: './stage.js',
      stages: ['page:metadata'],
      claims: [],
      load: async () => ({ name, apiVersion: 1, setup }),
    };
  }

  test.each([
    ['weird name<>', 'weird-name--'],
    ['p'.repeat(120), 'p'.repeat(100)],
  ])('sanitizes diagnostics from %j', async (name, shown) => {
    const runtime = await loadRuntimePlugins([
      stageLoader(name, (api) => {
        api.on('page:metadata', () => ({ action: 'keep', diagnostics: reported }));
      }),
    ]);
    const result = await runtime.run('page:metadata', { title: 'x' }, { pathname: '/one' });
    const details = { plugin: name, stage: 'page:metadata' };
    const long = 'x'.repeat(80);
    expect(JSON.stringify(result.diagnostics)).toBe(
      JSON.stringify([
        { version: 1, code: 'bad-code-', severity: 'info', message: `Plugin "${shown}" reported bad-code- during page:metadata.`, pathname: '/one', details },
        { version: 1, code: long, severity: 'warning', message: `Plugin "${shown}" reported ${long} during page:metadata.`, pathname: '/one', details },
        { version: 1, code: '---', severity: 'error', message: `Plugin "${shown}" reported --- during page:metadata.`, pathname: '/one', details },
      ]),
    );
  });

  /**
   * A result whose traps throw, so even reading its action fails. Awaiting the
   * hook reads `then`, which must pass, or the hook itself counts as failed.
   */
  function throwingProxy() {
    const boom = () => {
      throw new Error('trap boom');
    };
    return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : boom()), has: boom, getOwnPropertyDescriptor: boom, ownKeys: boom, getPrototypeOf: boom });
  }

  test.each([
    [
      'a diagnostic whose code getter throws',
      () => ({
        action: 'keep',
        diagnostics: [
          {
            get code() {
              throw new Error('getter boom');
            },
            message: 'm',
          },
        ],
      }),
      'plugin-invalid-diagnostics',
    ],
    [
      'a diagnostics getter that throws',
      () => ({
        action: 'keep',
        get diagnostics() {
          throw new Error('getter boom');
        },
      }),
      'plugin-invalid-diagnostics',
    ],
    [
      'an action getter that throws',
      () => ({
        get action() {
          throw new Error('getter boom');
        },
      }),
      'plugin-invalid-result',
    ],
    [
      'a value getter that throws',
      () => ({
        action: 'replace',
        get value() {
          throw new Error('getter boom');
        },
      }),
      'plugin-invalid-result',
    ],
    ['a Proxy result whose traps throw', throwingProxy, 'plugin-invalid-result'],
    ['a replacement the validator throws on', () => ({ action: 'replace', value: throwingProxy() }), 'plugin-invalid-replacement'],
  ])('isolates %s instead of rejecting', async (_name, hookResult, code) => {
    let laterRan = false;
    const runtime = await loadRuntimePlugins([
      stageLoader('throwing', (api) => {
        api.on('page:metadata', hookResult);
      }),
      stageLoader('later', (api) => {
        api.on('page:metadata', () => {
          laterRan = true;
        });
      }),
    ]);
    const validate = (/** @type {any} */ value) => typeof value.title === 'string';
    const result = await runtime.run('page:metadata', { title: 'x' }, { pathname: '/one', validate });
    expect(result).toMatchObject({ value: { title: 'x' }, isolated: true });
    expect(result.diagnostics).toEqual([expect.objectContaining({ code, pathname: '/one', details: { plugin: 'throwing', stage: 'page:metadata' } })]);
    expect(JSON.stringify(result.diagnostics)).not.toContain('boom');
    expect(laterRan).toBe(false);
  });

  test('drops undefined members and freezes the input, and rejects what JSON cannot carry', async () => {
    /** @type {unknown[]} */
    const seen = [];
    const runtime = await loadRuntimePlugins([
      stageLoader('reader', (api) => {
        api.on('page:metadata', ({ value }) => {
          seen.push(value, Object.isFrozen(value));
        });
      }),
    ]);
    await runtime.run('page:metadata', { a: 1, b: undefined, c: [1, undefined] }, { pathname: '/' });
    expect(seen).toEqual([{ a: 1, c: [1, null] }, true]);
    expect(Object.keys(/** @type {object} */ (seen[0]))).toEqual(['a', 'c']);
    for (const input of [{ n: 1n }, undefined, () => 1]) {
      await expect(runtime.run('page:metadata', input, { pathname: '/' })).rejects.toThrow(new TypeError('page:metadata runtime input must be serializable.'));
    }
  });
});
