import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as privateLock from '../../../base/cache/private-lock.js';
import { createIndexNowStateManifest, parseIndexNowAcknowledgment, parseIndexNowQueue, serializeIndexNowPrepareInput, sha256 } from '../build/indexnow-state.js';
import { writePrivateFile } from './indexnow-io.js';
import { prepareIndexNow } from './indexnow-prepare.js';
import { outputRootId } from '../../../base/output/build/ownership.js';

const roots = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Make the IndexNow lock release fail once, after really releasing it. */
function failIndexNowRelease() {
  const acquire = privateLock.acquirePrivateLock;
  vi.spyOn(privateLock, 'acquirePrivateLock').mockImplementation((path, messages, onReleaseError) => {
    const release = acquire(path, messages, onReleaseError);
    return () => {
      release();
      onReleaseError?.(Object.assign(new Error('private filesystem details'), { code: 'EACCES' }));
    };
  });
}

const fp = (name) => ({ url: `https://example.com/${name}`, fingerprint: sha256(name) });

describe('indexnow prepare', () => {
  test('keeps per-origin key references and withholds removals across incomplete domain inventories', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-multi-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    const origins = ['https://example.com', 'https://example.de'];
    const current = origins.map((origin) => ({ url: `${origin}/new`, fingerprint: sha256(origin) }));
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        inventoryComplete: false,
        key: { source: 'env', name: 'PRIMARY_KEY' },
        origins: [{ origin: origins[0] }, { origin: origins[1], key: { source: 'env', name: 'GERMAN_KEY' }, keyLocation: '/de-key.txt' }],
        current,
      }),
    );
    writePrivateFile(join(cache, 'ack-v1.json'), JSON.stringify({ version: 1, origins: origins.map((origin) => ({ origin, acknowledged: [{ url: `${origin}/old`, fingerprint: sha256('old') }] })) }));
    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins.map((entry) => entry.operations)).toEqual(current.map((entry) => [{ ...entry, operation: 'upsert' }]));
    expect(queue.origins.map((entry) => entry.key.name)).toEqual(['PRIMARY_KEY', 'GERMAN_KEY']);
    expect(queue.origins[1].keyLocation).toBe('/de-key.txt');
    expect(queue.origins.every((entry) => entry.operations.every((operation) => new URL(operation.url).origin === entry.origin))).toBe(true);
  });

  test('warns when the lock cannot be released, without changing the queue', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env', name: 'INDEXNOW_TEST_KEY' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('added')],
      }),
    );
    failIndexNowRelease();
    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root });
    expect(result.operations).toBe(1);
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins.map((entry) => entry.operations)).toEqual([[{ ...fp('added'), operation: 'upsert' }]]);
    expect(result.warnings).toEqual([expect.stringMatching(/^The IndexNow notification lock could not be released; .* Cause: filesystem:EACCES\.$/u)]);
    expect(JSON.stringify(result)).not.toContain('private filesystem details');
  });

  test('keeps the lock warning when the preparation itself fails', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    failIndexNowRelease();
    const error = await prepareIndexNow(join(root, 'dist'), { projectRoot: root }).then(
      () => {
        throw new Error('expected the preparation to fail');
      },
      (failure) => failure,
    );
    expect(error.warnings).toEqual([expect.stringMatching(/^The IndexNow notification lock could not be released; .* Cause: filesystem:EACCES\.$/u)]);
    expect(JSON.stringify(error.warnings)).not.toContain('private filesystem details');
  });

  test('uses the private ledger and emits a deterministic key-free queue', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    const secret = 'INDEXNOW_TEST_KEY_VALUE';
    const previous = process.env.INDEXNOW_TEST_KEY;
    process.env.INDEXNOW_TEST_KEY = secret;
    try {
      const input = {
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env', name: 'INDEXNOW_TEST_KEY' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('same'), fp('added')],
      };
      writePrivateFile(join(cache, 'prepare-input-v1.json'), serializeIndexNowPrepareInput(input));
      writePrivateFile(
        join(cache, 'ack-v1.json'),
        `${JSON.stringify(
          {
            version: 1,
            origins: [{ origin: 'https://example.com', acknowledged: [fp('same'), fp('removed')] }],
          },
          null,
          2,
        )}\n`,
      );

      const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root });
      expect(result.operations).toBe(2);
      const queueRaw = readFileSync(result.queuePath, 'utf8');
      const queue = parseIndexNowQueue(JSON.parse(queueRaw));
      expect(queue.origins[0].operations).toEqual([
        { url: 'https://example.com/added', operation: 'upsert', fingerprint: sha256('added') },
        { url: 'https://example.com/removed', operation: 'remove' },
      ]);
      expect(queue.origins[0].key).toEqual({ source: 'env', name: 'INDEXNOW_TEST_KEY' });
      expect(queueRaw).not.toContain(secret);
    } finally {
      if (previous === undefined) delete process.env.INDEXNOW_TEST_KEY;
      else process.env.INDEXNOW_TEST_KEY = previous;
    }
  });

  test('falls back to the older same-origin public acknowledgment', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('same'), fp('new')],
      }),
    );
    const deployed = createIndexNowStateManifest('https://example.com', [fp('old-current')], [fp('same')]);
    const fetch = async () =>
      new Response(JSON.stringify(deployed), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root, fetch });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins[0].operations).toEqual([{ url: 'https://example.com/new', operation: 'upsert', fingerprint: sha256('new') }]);
    const ack = parseIndexNowAcknowledgment(JSON.parse(readFileSync(result.acknowledgmentPath, 'utf8')));
    expect(ack.origins[0].acknowledged).toEqual([fp('same')]);
  });

  test('targets the exact built public state while using older deployed acknowledgments', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    const dist = join(root, 'dist');
    const statePath = join(dist, '.well-known', 'astro-aeo-indexnow-v1.json');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('a')],
      }),
    );
    const built = createIndexNowStateManifest('https://example.com', [fp('a')], [fp('newer-ack')]);
    writePrivateFile(statePath, `${JSON.stringify(built, null, 2)}\n`);
    const deployed = createIndexNowStateManifest('https://example.com', [fp('old')], [fp('older-ack')]);

    const result = await prepareIndexNow(dist, {
      projectRoot: root,
      fetch: async () => new Response(JSON.stringify(deployed), { status: 200 }),
    });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins[0].targetDigest).toBe(built.digest);
    expect(queue.origins[0].operations.map((item) => item.url)).toEqual(['https://example.com/a', 'https://example.com/older-ack']);
  });

  test('finds a base-prefixed public URL at the root-relative dist path', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    const dist = join(root, 'dist');
    const statePath = join(dist, '.well-known', 'astro-aeo-indexnow-v1.json');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '/docs',
        statePathname: '/docs/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('a')],
      }),
    );
    const built = createIndexNowStateManifest('https://example.com', [fp('a')], []);
    writePrivateFile(statePath, `${JSON.stringify(built, null, 2)}\n`);

    const result = await prepareIndexNow(dist, {
      projectRoot: root,
      fetch: async () => new Response(JSON.stringify(built), { status: 200 }),
    });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins[0].targetDigest).toBe(built.digest);
  });

  test('reads the build folder the ledger records when none is given', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const dist = join(root, 'dist', 'client');
    writePrivateFile(join(root, '.astro', 'aeo-cache', 'ownership-v1.json'), JSON.stringify({ version: 1, outputRootId: outputRootId(dist), base: '/', artifacts: [], groups: [] }));
    writePrivateFile(
      join(root, '.astro', 'aeo-cache', 'indexnow', 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('a')],
      }),
    );
    // The built state differs from the deployed one, so the target shows which file was read.
    const built = createIndexNowStateManifest('https://example.com', [fp('a')], [fp('newer-ack')]);
    writePrivateFile(join(dist, '.well-known', 'astro-aeo-indexnow-v1.json'), `${JSON.stringify(built, null, 2)}\n`);
    const deployed = createIndexNowStateManifest('https://example.com', [fp('old')], [fp('older-ack')]);

    const result = await prepareIndexNow(undefined, {
      projectRoot: root,
      fetch: async () => new Response(JSON.stringify(deployed), { status: 200 }),
    });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins[0].targetDigest).toBe(built.digest);
  });

  test('adopts deployed acknowledgments when the private entry is empty', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('same'), fp('added')],
      }),
    );
    writePrivateFile(
      join(cache, 'ack-v1.json'),
      `${JSON.stringify(
        {
          version: 1,
          origins: [{ origin: 'https://example.com', acknowledged: [] }],
        },
        null,
        2,
      )}\n`,
    );
    const deployed = createIndexNowStateManifest('https://example.com', [fp('same')], [fp('same')]);

    const result = await prepareIndexNow(join(root, 'dist'), {
      projectRoot: root,
      fetch: async () => new Response(JSON.stringify(deployed), { status: 200 }),
    });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins[0].operations).toEqual([{ url: 'https://example.com/added', operation: 'upsert', fingerprint: sha256('added') }]);
    const ack = parseIndexNowAcknowledgment(JSON.parse(readFileSync(result.acknowledgmentPath, 'utf8')));
    expect(ack.origins).toHaveLength(1);
    // The public acknowledgment is adopted: only the deployed entry, the queued
    // upsert is acknowledged later after a successful submit.
    expect(ack.origins[0].acknowledged.map((item) => item.url)).toEqual(['https://example.com/same']);
  });

  test('keeps an unresolved empty acknowledgment unresolved when the fetch fails', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('same'), fp('added')],
      }),
    );
    writePrivateFile(
      join(cache, 'ack-v1.json'),
      `${JSON.stringify(
        {
          version: 1,
          origins: [{ origin: 'https://example.com', acknowledged: [] }],
        },
        null,
        2,
      )}\n`,
    );

    const result = await prepareIndexNow(join(root, 'dist'), {
      projectRoot: root,
      fetch: async () => {
        throw new Error('offline');
      },
    });
    expect(result.warnings[0]).toMatch(/could not use deployed state/u);
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins[0].operations).toEqual([
      { url: 'https://example.com/added', operation: 'upsert', fingerprint: sha256('added') },
      { url: 'https://example.com/same', operation: 'upsert', fingerprint: sha256('same') },
    ]);
    // The origin stays unresolved rather than being persisted as an empty acknowledgment.
    const ack = parseIndexNowAcknowledgment(JSON.parse(readFileSync(result.acknowledgmentPath, 'utf8')));
    expect(ack.origins).toEqual([]);
  });

  test('keeps public fetch failure safe by queueing every current URL', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('a')],
      }),
    );
    const result = await prepareIndexNow(join(root, 'dist'), {
      projectRoot: root,
      fetch: async () => {
        throw new Error('offline');
      },
    });
    expect(result.warnings[0]).toMatch(/could not use deployed state/u);
    expect(result.operations).toBe(1);
  });

  test('rejects a malformed transferred private ledger', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('a')],
      }),
    );
    writePrivateFile(join(cache, 'ack-v1.json'), '{}');
    await expect(prepareIndexNow(join(root, 'dist'), { projectRoot: root })).rejects.toThrow(/invalid IndexNow acknowledgment ledger/u);
  });

  test('drops stale cache origins that are no longer configured', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        current: [fp('a')],
      }),
    );
    writePrivateFile(
      join(cache, 'pending-v1.json'),
      `${JSON.stringify(
        {
          version: 1,
          origins: [
            {
              origin: 'https://retired.example.com',
              mode: 'private',
              strict: false,
              targetDigest: sha256('stale'),
              key: { source: 'env' },
              operations: [{ url: 'https://retired.example.com/stale', operation: 'upsert', fingerprint: sha256('stale') }],
            },
          ],
        },
        null,
        2,
      )}\n`,
    );

    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins.map((item) => item.origin)).toEqual(['https://example.com']);
    expect(queue.origins.some((item) => item.key.source === 'env' && item.origin !== 'https://example.com')).toBe(false);
    expect(result.warnings.join('\n')).toMatch(/no longer configured/u);
  });

  test('keeps i18n domain URLs that carry no per-origin override', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        // Only the primary origin has an override. The German domain is an Astro
        // i18n origin: eligible for notification, but absent from `origins`.
        origins: [{ origin: 'https://example.com' }],
        eligibleOrigins: ['https://example.com', 'https://example.de'],
        current: [
          { url: 'https://example.com/a', fingerprint: sha256('a') },
          { url: 'https://example.de/a', fingerprint: sha256('de-a') },
        ],
      }),
    );

    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root });
    const queue = parseIndexNowQueue(JSON.parse(readFileSync(result.queuePath, 'utf8')));
    expect(queue.origins.map((item) => item.origin).sort()).toEqual(['https://example.com', 'https://example.de']);
    expect(result.warnings.join('\n')).not.toMatch(/no longer configured/u);
  });

  test('rejects --input with config source before importing config', async () => {
    await expect(prepareIndexNow('dist', { source: 'config', input: 'x' })).rejects.toThrow(/only with --source cache/u);
  });

  test('supports an explicit config provider and executes it only in config mode', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-'));
    roots.push(root);
    let loaded = 0;
    const result = await prepareIndexNow(join(root, 'dist'), {
      source: 'config',
      projectRoot: root,
      async loadConfig() {
        loaded += 1;
        return {
          version: 1,
          projectRoot: root,
          mode: 'private',
          submit: 'changed',
          strict: false,
          base: '',
          statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
          key: { source: 'env' },
          origins: [{ origin: 'https://example.com' }],
          current: [fp('a')],
        };
      },
    });
    expect(loaded).toBe(1);
    expect(result.operations).toBe(1);
  });
});

describe('indexnow prepare without a carried ledger', () => {
  const ORIGIN = 'https://example.com';
  const BASELINE = /found no acknowledged URLs for https:\/\/example\.com, so every current URL is queued again/u;

  /**
   * A project whose cached prepare input lists `current`, with an optional local ledger.
   * @param {{ mode?: 'public'|'private'|'stateless'; current: any[]; ledger?: any[] }} options
   */
  function release({ mode = 'public', current, ledger }) {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-indexnow-baseline-'));
    roots.push(root);
    const cache = join(root, '.astro', 'aeo-cache', 'indexnow');
    writePrivateFile(
      join(cache, 'prepare-input-v1.json'),
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode,
        submit: mode === 'stateless' ? 'all' : 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: ORIGIN }],
        current,
      }),
    );
    if (ledger) writePrivateFile(join(cache, 'ack-v1.json'), JSON.stringify({ version: 1, origins: [{ origin: ORIGIN, acknowledged: ledger }] }));
    return root;
  }

  /** @param {unknown} state */
  const serve = (state) => async () => new Response(JSON.stringify(state), { status: 200 });

  test('warns when the deployed state of an earlier release acknowledges nothing', async () => {
    const root = release({ current: [fp('a'), fp('b')] });
    const earlier = createIndexNowStateManifest(ORIGIN, [fp('a'), fp('old')], []);
    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root, fetch: serve(earlier) });
    expect(result.operations).toBe(2);
    expect(result.warnings).toEqual([expect.stringMatching(BASELINE)]);
    expect(result.warnings[0]).toContain('lists 2 page(s) but acknowledges none');
    expect(result.warnings[0]).toContain('.astro/aeo-cache/indexnow/');
  });

  test('stays silent on a first release', async () => {
    // Before the first deploy there is no deployed state at all.
    const before = release({ current: [fp('a')] });
    const missing = await prepareIndexNow(join(before, 'dist'), { projectRoot: before, fetch: async () => new Response('', { status: 404 }) });
    expect(missing.warnings).toEqual([expect.stringMatching(/could not use deployed state/u)]);
    // After the first deploy the deployed file is this build's own state.
    const after = release({ current: [fp('a')] });
    const own = createIndexNowStateManifest(ORIGIN, [fp('a')], []);
    expect((await prepareIndexNow(join(after, 'dist'), { projectRoot: after, fetch: serve(own) })).warnings).toEqual([]);
    // A deployed state that lists no page has nothing to lose either.
    const empty = release({ current: [fp('a')] });
    expect((await prepareIndexNow(join(empty, 'dist'), { projectRoot: empty, fetch: serve(createIndexNowStateManifest(ORIGIN, [], [])) })).warnings).toEqual([]);
  });

  test('stays silent when this build has no page for the origin, since nothing is queued', async () => {
    const root = release({ current: [] });
    const earlier = createIndexNowStateManifest(ORIGIN, [fp('a'), fp('old')], []);
    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root, fetch: serve(earlier) });
    expect(result.operations).toBe(0);
    expect(result.warnings).toEqual([]);
  });

  test('stays silent when a ledger exists or the deployed state acknowledges pages', async () => {
    const carried = release({ current: [fp('a'), fp('b')], ledger: [fp('a')] });
    const unused = async () => {
      throw new Error('a carried ledger needs no deployed state');
    };
    const result = await prepareIndexNow(join(carried, 'dist'), { projectRoot: carried, fetch: unused });
    expect(result.warnings).toEqual([]);
    expect(result.operations).toBe(1);
    const acknowledged = release({ current: [fp('a'), fp('b')] });
    const deployed = createIndexNowStateManifest(ORIGIN, [fp('a'), fp('old')], [fp('a')]);
    expect((await prepareIndexNow(join(acknowledged, 'dist'), { projectRoot: acknowledged, fetch: serve(deployed) })).warnings).toEqual([]);
  });

  test.each(['private', 'stateless'])('stays silent in %s mode', async (mode) => {
    const root = release({ mode: /** @type {'private'|'stateless'} */ (mode), current: [fp('a'), fp('b')] });
    const earlier = createIndexNowStateManifest(ORIGIN, [fp('a'), fp('old')], []);
    const result = await prepareIndexNow(join(root, 'dist'), { projectRoot: root, fetch: serve(earlier) });
    expect(result.warnings).toEqual([]);
    expect(result.operations).toBe(2);
  });
});
