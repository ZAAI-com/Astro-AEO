import { expect, test } from 'vitest';
import { resolveConfig } from '../../../engine/config/config.js';
import { planCorpusArtifacts } from '../corpus-artifacts.js';
import { createPluginDispatcher } from '../../../request/plugins/build/dispatcher.js';
import { validateRagReplacement } from './rag-records.js';
import { countApproximateTokens } from '../corpus-tokenizer.js';
import { isPotentialCorpusArtifactPath, corpusRoutePatterns } from '../corpus-topology.js';
import { sha256Digest } from '../../../base/shared/hash.js';
import { stageCorpusArtifacts } from '../build/emit-corpus.js';

const origin = 'https://example.test';
const page = (locale = 'en', version) => ({
  id: `/${locale}/${version ?? 'guide'}`,
  pathname: `/${locale}/${version ?? 'guide'}`,
  ...(version ? { version } : {}),
  locale,
  language: locale,
  origin,
  url: `${origin}/${locale}/${version ?? 'guide'}`,
  title: 'Guide',
  description: '',
  markdown: '# Guide\n\nPublic paragraph.',
  source: { body: 'PRIVATE MDX' },
  mdHref: `/${locale}/${version ?? 'guide'}.md`,
  aeoTokens: [],
  directives: { index: true, includeInLlms: true, includeInLlmsFull: true, generateMarkdown: true },
});
const input = (options = {}, pages = [page()]) => ({ config: resolveConfig(options), pages, origin, base: '/docs', siteMeta: { name: 'Docs', description: '' } });
const hook = (dispatcher) => (record) => dispatcher.run('rag:record', record, { pathname: record.metadata.pathname, validate: (value) => validateRagReplacement(value, record) });

test('private is default and disabled plans have no records, artifacts or routes', async () => {
  const disabled = await planCorpusArtifacts(input());
  expect(disabled).not.toHaveProperty('ragRecords');
  const privateInput = input({ corpus: { rag: { enabled: true } } });
  const plan = await planCorpusArtifacts(privateInput);
  expect(plan.ragRecords).toHaveLength(2);
  expect(plan.artifacts).toEqual(disabled.artifacts);
  expect(isPotentialCorpusArtifactPath('/llms/rag.jsonl', privateInput.config)).toBe(false);
  expect(corpusRoutePatterns(privateInput.config).join('\n')).not.toContain('rag');
});

test.each(['auto', 'global', 'locale', 'both'])('uses shared %s base/locale/version topology and request-time parity', async (indexes) => {
  const request = input({ i18n: { indexes }, corpus: { rag: { enabled: true, publish: true }, versions: { current: 'v2', order: ['v1'] }, manifest: { enabled: true } } }, [page('en'), page('fr'), page('en', 'v1'), page('fr', 'v1')]);
  const plan = await planCorpusArtifacts(request);
  expect(plan.diagnostics.filter((entry) => entry.severity === 'error')).toEqual([]);
  const rag = plan.artifacts.filter((entry) => entry.kind === 'rag');
  const root = ['/llms/rag.jsonl', '/v1/llms/rag.jsonl'];
  const localized = ['/en/llms/rag.jsonl', '/fr/llms/rag.jsonl', '/en/v1/llms/rag.jsonl', '/fr/v1/llms/rag.jsonl'];
  expect(rag.map((entry) => entry.pathname).sort()).toEqual((indexes === 'global' ? root : indexes === 'both' ? [...root, ...localized] : localized).sort());
  for (const artifact of rag) {
    expect(isPotentialCorpusArtifactPath(artifact.pathname, request.config)).toBe(true);
    const records = artifact.contents
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(records.every((record) => record.metadata.contentVersion === artifact.version)).toBe(true);
    expect(artifact.contents).not.toContain('PRIVATE MDX');
    expect(plan.manifest.artifacts).toContainEqual(expect.objectContaining({ pathname: `/docs${artifact.pathname}`, kind: 'rag', hash: await sha256Digest(artifact.contents) }));
  }
  expect((await planCorpusArtifacts({ ...request, requestTime: true })).ragRecords).toEqual(plan.ragRecords);
});

test('RAG can be the only enabled public corpus and canonical manifest family', async () => {
  const plan = await planCorpusArtifacts(input({ corpus: { index: { enabled: false }, full: { enabled: false }, rag: { enabled: true, publish: true }, manifest: { enabled: true } } }));
  expect(plan.manifest.locales[0].canonicalArtifact).toBe('/docs/llms/rag.jsonl');
});

test('one tokenizer transaction restarts all versions before hooks run exactly once', async () => {
  const request = input({ corpus: { rag: { enabled: true, publish: true }, versions: { current: 'v2', order: ['v1'] } } }, [page('en'), page('en', 'v1')]);
  let hooks = 0;
  const plan = await planCorpusArtifacts({
    ...request,
    tokenizerProbed: true,
    tokenizer: {
      apiVersion: 1,
      name: 'custom',
      version: '1',
      approximate: false,
      count(text) {
        if (text.includes('v1')) throw Error('SECRET');
        return text.length;
      },
    },
    ragHook: async (record) => {
      hooks++;
      return { value: record, isolated: false, diagnostics: [] };
    },
  });
  expect(hooks).toBe(4);
  expect(plan.ragRecords.every((record) => record.tokenizer.name === 'astro-aeo-approx' && record.tokenCount === countApproximateTokens(record.text))).toBe(true);
  expect(plan.diagnostics.filter((entry) => entry.code === 'corpus-tokenizer-fallback')).toHaveLength(1);
});

test('validated replacement and explicit record drop update public JSONL and manifest hashes', async () => {
  const dispatcher = await createPluginDispatcher({
    command: 'build',
    plugins: [
      {
        name: 'rag',
        apiVersion: 1,
        setup(api) {
          api.on('rag:record', ({ value }) => (value.kind === 'page' ? { action: 'drop' } : { action: 'replace', value: { ...value, metadata: { ...value.metadata, category: 'documentation' } } }));
        },
      },
    ],
  });
  const plan = await planCorpusArtifacts({ ...input({ corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true } } }), ragHook: hook(dispatcher) });
  expect(plan.ragRecords).toHaveLength(1);
  expect(plan.ragRecords[0].metadata.category).toBe('documentation');
  const artifact = plan.artifacts.find((entry) => entry.kind === 'rag');
  expect(artifact.tokenCount).toBe(countApproximateTokens(artifact.contents));
  expect(plan.manifest.artifacts.find((entry) => entry.kind === 'rag').hash).toBe(await sha256Digest(artifact.contents));
});

test.each(['malformed', 'isolate', 'throw'])('fails closed for %s hooks, not an authorized drop', async (behavior) => {
  const dispatcher = await createPluginDispatcher({
    command: 'build',
    plugins: [
      {
        name: 'rag',
        apiVersion: 1,
        setup(api) {
          api.on(
            'rag:record',
            ({ value }) => {
              if (behavior === 'throw') throw Error('SECRET');
              return behavior === 'isolate' ? { action: 'isolate' } : { action: 'replace', value: { ...value, text: 'FORGED' } };
            },
            { recoverable: behavior === 'malformed' },
          );
        },
      },
    ],
  });
  const plan = await planCorpusArtifacts({ ...input({ corpus: { rag: { enabled: true, publish: true } } }), ragHook: hook(dispatcher) });
  expect(plan.ragRecords).toEqual([]);
  expect(plan.artifacts.some((entry) => entry.kind === 'rag')).toBe(false);
  expect(JSON.stringify(plan.diagnostics)).not.toContain('SECRET');
  // Withholding the export is its own outcome, not a skipped file.
  expect(plan.diagnostics.some((entry) => entry.code === 'rag-no-eligible-pages')).toBe(false);
});

test('authorized thrown exceptions keep valid records and continue later hooks', async () => {
  const dispatcher = await createPluginDispatcher({
    command: 'build',
    plugins: [
      {
        name: 'rag',
        apiVersion: 1,
        setup(api) {
          api.on(
            'rag:record',
            () => {
              throw Error('SECRET');
            },
            { recoverable: true },
          );
          api.on('rag:record', ({ value }) => ({ action: 'replace', value: { ...value, metadata: { ...value.metadata, category: 'later' } } }));
        },
      },
    ],
  });
  const plan = await planCorpusArtifacts({ ...input({ corpus: { rag: { enabled: true } } }), ragHook: hook(dispatcher) });
  expect(plan.ragRecords.every((record) => record.metadata.category === 'later')).toBe(true);
  expect(plan.diagnostics.every((entry) => entry.code === 'plugin-hook-recovered')).toBe(true);
});

test('replacement metadata count failures restart every version/family with one tokenizer identity', async () => {
  const request = input({ corpus: { rag: { enabled: true, publish: true }, versions: { current: 'v2', order: ['v1'] }, manifest: { enabled: true } } }, [page('en'), page('en', 'v1')]);
  const dispatcher = await createPluginDispatcher({
    command: 'build',
    plugins: [
      {
        name: 'labels',
        apiVersion: 1,
        setup(api) {
          api.on('rag:record', ({ value }) => ({ action: 'replace', value: { ...value, metadata: { ...value.metadata, category: 'metadata-count-failure' } } }));
        },
      },
    ],
  });
  const plan = await planCorpusArtifacts({
    ...request,
    ragHook: hook(dispatcher),
    tokenizerProbed: true,
    tokenizer: {
      apiVersion: 1,
      name: 'custom',
      version: '1',
      approximate: false,
      count(text) {
        if (text.includes('metadata-count-failure')) throw Error('PRIVATE DIAGNOSTIC');
        return text.length;
      },
    },
  });
  expect(plan.manifest.tokenizer.name).toBe('astro-aeo-approx');
  expect(plan.manifest.tokenizerFallback).toEqual({ reason: 'count' });
  expect(plan.ragRecords.every((record) => record.tokenizer.name === 'astro-aeo-approx' && record.tokenCount === countApproximateTokens(record.text))).toBe(true);
  expect(plan.artifacts.every((artifact) => artifact.tokenCount === countApproximateTokens(artifact.contents))).toBe(true);
  expect(plan.manifests.every((scoped) => scoped.manifest.tokenizer.name === 'astro-aeo-approx')).toBe(true);
  expect(JSON.stringify(plan.diagnostics)).not.toContain('PRIVATE DIAGNOSTIC');
});

test('recounts changed RAG artifacts through the cache with a serializable tokenizer identity', async () => {
  /** @type {unknown[]} */
  const identities = [];
  const request = {
    ...input({ corpus: { rag: { enabled: true, publish: true } } }),
    ragHook: async (record) => ({ value: { ...record, metadata: { ...record.metadata, category: 'changed' } }, diagnostics: [], isolated: false }),
    cachedCount: (identity, _text, _options, compute) => {
      identities.push(identity);
      return compute();
    },
  };
  const plan = await planCorpusArtifacts(request);
  expect(plan.artifacts.find((entry) => entry.kind === 'rag').contents).toContain('changed');
  expect(identities.length).toBeGreaterThan(0);
  for (const identity of identities) {
    expect(identity).toEqual({ name: 'astro-aeo-approx', version: '1', approximate: true });
    expect(Object.values(identity).some((value) => typeof value === 'function')).toBe(false);
  }
});

test('skipped RAG files of every version and locale raise one finding and are listed nowhere', async () => {
  const hidden = (locale, version) => ({ ...page(locale, version), aeoTokens: ['noindex'] });
  const request = input({ i18n: { indexes: 'both' }, corpus: { rag: { enabled: true, publish: true }, versions: { current: 'v2', order: ['v1'] }, manifest: { enabled: true } } }, [page('en'), hidden('fr'), hidden('en', 'v1'), hidden('fr', 'v1')]);
  for (const plan of [await planCorpusArtifacts(request), await planCorpusArtifacts({ ...request, requestTime: true })]) {
    expect(plan.artifacts.filter((entry) => entry.kind === 'rag').map((entry) => entry.pathname)).toEqual(['/llms/rag.jsonl', '/en/llms/rag.jsonl']);
    const skipped = plan.diagnostics.filter((entry) => entry.code === 'rag-no-eligible-pages');
    expect(skipped).toHaveLength(1);
    expect(skipped[0].severity).toBe('info');
    expect(skipped[0].message).toMatch(/^4 public RAG files were not published because/);
    expect(skipped[0].details).toEqual({ pathnames: ['/fr/llms/rag.jsonl', '/v1/llms/rag.jsonl', '/en/v1/llms/rag.jsonl', '/fr/v1/llms/rag.jsonl'] });
    expect(plan.diagnostics.filter((entry) => entry.severity === 'error')).toEqual([]);
    const listed = [plan.manifest, ...plan.manifests.map((scoped) => scoped.manifest)].flatMap((manifest) => manifest.artifacts.filter((entry) => entry.kind === 'rag').map((entry) => entry.pathname));
    expect(listed.sort()).toEqual(['/docs/en/llms/rag.jsonl', '/docs/llms/rag.jsonl']);
    for (const pathname of skipped[0].details.pathnames) expect(isPotentialCorpusArtifactPath(pathname, request.config)).toBe(true);
  }
});

test('a build with records keeps every RAG file and raises no skip finding', async () => {
  const plan = await planCorpusArtifacts(input({ i18n: { indexes: 'both' }, corpus: { rag: { enabled: true, publish: true } } }, [page('en'), page('fr')]));
  expect(plan.artifacts.filter((entry) => entry.kind === 'rag').map((entry) => entry.pathname)).toEqual(['/llms/rag.jsonl', '/en/llms/rag.jsonl', '/fr/llms/rag.jsonl']);
  expect(plan.diagnostics.some((entry) => entry.code === 'rag-no-eligible-pages')).toBe(false);
});

const dropWhere = (predicate) => async (record) => ({ value: record, diagnostics: [], isolated: false, dropped: predicate(record) });

test('a file whose every record a hook drops is skipped like one with no eligible page, at build and request time', async () => {
  const request = { ...input({ i18n: { indexes: 'both' }, corpus: { rag: { enabled: true, publish: true }, versions: { current: 'v2', order: ['v1'] }, manifest: { enabled: true } } }, [page('en'), page('fr'), page('en', 'v1'), page('fr', 'v1')]), ragHook: dropWhere(() => true) };
  for (const plan of [await planCorpusArtifacts(request), await planCorpusArtifacts({ ...request, requestTime: true })]) {
    expect(plan.ragRecords).toEqual([]);
    expect(plan.artifacts.some((entry) => entry.kind === 'rag')).toBe(false);
    const skipped = plan.diagnostics.filter((entry) => entry.code === 'rag-no-eligible-pages');
    expect(skipped).toHaveLength(1);
    expect(skipped[0].message).toBe('6 public RAG files were not published because each would hold no record: no page in its scope is eligible (noindex, no-llms, no-llms-full or excluded from the corpus), or a rag:record hook dropped every record.');
    expect(skipped[0].details.pathnames.sort()).toEqual(['/en/llms/rag.jsonl', '/en/v1/llms/rag.jsonl', '/fr/llms/rag.jsonl', '/fr/v1/llms/rag.jsonl', '/llms/rag.jsonl', '/v1/llms/rag.jsonl']);
    // The manifests stay: their canonical artifacts are the llms.txt files, not the emptied RAG files.
    expect(plan.manifest.locales.every((locale) => locale.canonicalArtifact.endsWith('/llms.txt'))).toBe(true);
    expect(plan.manifests.map((scoped) => scoped.pathname)).toEqual(['/v1/llms/manifest.json']);
    const listed = [plan.manifest, ...plan.manifests.map((scoped) => scoped.manifest)].flatMap((manifest) => manifest.artifacts.filter((entry) => entry.kind === 'rag'));
    expect(listed).toEqual([]);
  }
});

test('hook drops merge with planner skips into one finding, and a locale with records keeps its file', async () => {
  const hidden = { ...page('de'), aeoTokens: ['noindex'] };
  const request = { ...input({ i18n: { indexes: 'locale' }, corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true } } }, [page('en'), page('fr'), hidden]), ragHook: dropWhere((record) => record.metadata.locale === 'fr') };
  const plan = await planCorpusArtifacts(request);
  const rag = plan.artifacts.filter((entry) => entry.kind === 'rag');
  expect(rag.map((entry) => entry.pathname)).toEqual(['/en/llms/rag.jsonl']);
  expect(rag[0].contents).toContain('"locale":"en"');
  expect(rag[0].tokenCount).toBe(countApproximateTokens(rag[0].contents));
  const skipped = plan.diagnostics.filter((entry) => entry.code === 'rag-no-eligible-pages');
  expect(skipped).toHaveLength(1);
  expect(skipped[0].severity).toBe('info');
  expect(skipped[0].details).toEqual({ pathnames: ['/de/llms/rag.jsonl', '/fr/llms/rag.jsonl'] });
  expect(plan.manifest.artifacts.filter((entry) => entry.kind === 'rag')).toEqual([expect.objectContaining({ pathname: '/docs/en/llms/rag.jsonl', hash: await sha256Digest(rag[0].contents) })]);
});

test('a hook that drops only some records keeps the file and raises no skip finding', async () => {
  const plan = await planCorpusArtifacts({ ...input({ corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true } } }), ragHook: dropWhere((record) => record.kind === 'page') });
  expect(plan.ragRecords).toHaveLength(1);
  const rag = plan.artifacts.filter((entry) => entry.kind === 'rag');
  expect(rag).toHaveLength(1);
  expect(rag[0].contents.trim().split('\n')).toHaveLength(1);
  expect(plan.diagnostics.some((entry) => entry.code === 'rag-no-eligible-pages')).toBe(false);
});

const ragOnly = (extra = {}) => ({ corpus: { index: { enabled: false }, full: { enabled: false }, rag: { enabled: true, publish: true }, manifest: { enabled: true }, ...extra } });

test('a manifest whose canonical RAG file a hook emptied is skipped with one info, at build and request time', async () => {
  const request = { ...input(ragOnly()), ragHook: dropWhere(() => true) };
  for (const plan of [await planCorpusArtifacts(request), await planCorpusArtifacts({ ...request, requestTime: true })]) {
    expect(plan.artifacts).toEqual([]);
    expect(plan.manifest).toBeUndefined();
    expect(plan.manifestText).toBeUndefined();
    expect(plan.diagnostics.map((entry) => `${entry.code} ${entry.severity}`)).toEqual(['rag-no-eligible-pages info', 'corpus-manifest-no-eligible-pages info']);
    expect(plan.diagnostics[1].details).toEqual({ pathnames: ['/llms/manifest.json'] });
  }
});

test('hook drops merge every versioned manifest they empty into one info', async () => {
  const request = { ...input(ragOnly({ versions: { current: 'v2', order: ['v1'] } }), [page('en'), page('en', 'v1')]), ragHook: dropWhere(() => true) };
  const plan = await planCorpusArtifacts(request);
  expect(plan.manifest).toBeUndefined();
  expect(plan.manifests).toEqual([]);
  const skipped = plan.diagnostics.filter((entry) => entry.code === 'corpus-manifest-no-eligible-pages');
  expect(skipped).toEqual([expect.objectContaining({ severity: 'info', message: expect.stringMatching(/^2 corpus manifests were not written because/), details: { pathnames: ['/llms/manifest.json', '/v1/llms/manifest.json'] } })]);
  expect(plan.diagnostics.filter((entry) => entry.severity === 'error')).toEqual([]);
});

// Archive manifests are cut from the host manifest, which needs the current version's RAG file:
// they go with it, so build and request time agree, and the one info lists every path.
test('a hook that empties only the current version drops the archive manifests too, at build and request time', async () => {
  const pages = [page('en'), page('en', 'v1')];
  const config = ragOnly({ versions: { current: 'v2', order: ['v1'] } });
  const ragHook = dropWhere((record) => record.metadata.contentVersion === 'v2');
  for (const plan of [await planCorpusArtifacts({ ...input(config, pages), ragHook }), await planCorpusArtifacts({ ...input(config, pages), ragHook, requestTime: true })]) {
    expect(plan.artifacts.map((entry) => entry.pathname)).toEqual(['/v1/llms/rag.jsonl']);
    expect(plan.manifest).toBeUndefined();
    // Request time serves archive manifests from this list.
    expect(plan.manifests).toEqual([]);
    expect(plan.diagnostics.filter((entry) => entry.code === 'corpus-manifest-no-eligible-pages')).toEqual([expect.objectContaining({ severity: 'info', details: { pathnames: ['/llms/manifest.json', '/v1/llms/manifest.json'] } })]);
  }
  const writes = [];
  const env = { siteUrl: origin, base: '/docs', siteMeta: { name: 'Docs', description: '' }, writer: { write: (/** @type {any} */ entry) => writes.push(entry.route) }, diagnostics: [], ragHook };
  await stageCorpusArtifacts(pages, resolveConfig(config), env);
  expect(writes).toEqual(['/v1/llms/rag.jsonl']);
  expect(env.diagnostics.map((entry) => `${entry.code} ${entry.severity}`)).toEqual(['rag-no-eligible-pages info', 'corpus-manifest-no-eligible-pages info']);
});

test('isolation withholds the RAG file and its manifest without a skip finding', async () => {
  const plan = await planCorpusArtifacts({ ...input(ragOnly()), ragHook: async (record) => ({ value: record, diagnostics: [], isolated: true }) });
  expect(plan.artifacts).toEqual([]);
  expect(plan.manifest).toBeUndefined();
  expect(plan.diagnostics.some((entry) => entry.code === 'rag-no-eligible-pages' || entry.code === 'corpus-manifest-no-eligible-pages')).toBe(false);
});

test('splits an oversized table identically at build and request time', async () => {
  const header = '| Plan | Seats | Price | Includes |\n| ---- | ----- | ----- | -------- |';
  const rows = Array.from({ length: 40 }, (_, index) => `| Plan ${index + 1} | ${(index + 1) * 5} | ${(index + 1) * 9} | Email support and onboarding call |`);
  const request = input({ corpus: { rag: { enabled: true, publish: true } } }, [{ ...page(), markdown: `# Pricing\n\n${header}\n${rows.join('\n')}` }]);
  const plan = await planCorpusArtifacts(request);
  const chunks = plan.ragRecords.filter((record) => record.kind === 'chunk');
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.slice(1).every((record) => record.text.startsWith(`(continued)\n\n${header}\n`))).toBe(true);
  expect(chunks.every((record) => !record.oversized && record.tokenCount <= 512)).toBe(true);
  expect(plan.diagnostics.filter((entry) => entry.code === 'rag-chunk-over-budget')).toEqual([]);
  expect((await planCorpusArtifacts({ ...request, requestTime: true })).ragRecords).toEqual(plan.ragRecords);
});
