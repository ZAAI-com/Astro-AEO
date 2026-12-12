import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { resolveConfig } from '../../engine/config/config.js';
import { createLocaleSnapshot } from '../../base/shared/locale.js';
import { planCorpusArtifacts } from './corpus-artifacts.js';
import { countApproximateTokens } from './corpus-tokenizer.js';
import { fixture } from '../../../testing/paths.js';

// Pins for the unversioned corpus planner. The order of artifacts, diagnostics,
// token counts and cache-hook calls is behavior: these tests record all of it so a
// restructuring of `planUnversionedCorpus` that reorders anything shows up here.

const ORIGIN = 'https://example.test';
const siteMeta = { name: 'Example', description: 'Corpus fixture' };
const SNAPSHOTS = fixture('corpus', 'plan-matrix');

const GUIDE = [
  'Install the package, then add it to the integrations list of the project configuration.',
  'Every page that renders gets a Markdown companion with the same canonical address.',
  'The corpus groups those companions into sections and plans text files for each locale.',
  'Budgets decide how much of each page reaches the small corpus and every chunk file.',
  'Builds and request-time middleware plan the same strings from the same page records.',
];

/**
 * @param {string} locale
 * @param {string} path
 * @param {string} title
 * @param {string} markdown
 */
function page(locale, path, title, markdown) {
  const pathname = `/${locale}${path}`;
  const canonicalUrl = `${ORIGIN}${pathname}`;
  const mdPath = `${pathname.replace(/\/$/, '')}.md`;
  return {
    id: pathname,
    pathname,
    url: canonicalUrl,
    canonicalUrl,
    markdownUrl: `${ORIGIN}${mdPath}`,
    mdHref: mdPath,
    title,
    description: `${title} (${locale})`,
    markdown,
    language: locale,
    locale,
    aeoTokens: [],
    directives: { index: true, includeInLlms: true, includeInLlmsFull: true, generateMarkdown: true },
    source: { kind: 'rendered', strategy: 'rendered' },
  };
}

/** @param {string} locale */
function localePages(locale) {
  return [page(locale, '/', `Home ${locale}`, `# Home ${locale}\n\nWelcome to the ${locale} site.`), page(locale, '/guide', `Guide ${locale}`, [`# Guide ${locale}`, ...GUIDE.map((line) => `${line} (${locale})`)].join('\n\n'))];
}

/** @param {string[]} locales */
function i18nFor(locales) {
  return createLocaleSnapshot({ locales, defaultLocale: 'en', routing: { prefixDefaultLocale: true } }, ORIGIN);
}

const MODES = /** @type {const} */ (['auto', 'global', 'locale', 'both']);
const LOCALE_SETS = /** @type {const} */ ([
  ['one', ['en']],
  ['two', ['en', 'fr']],
]);
const FAMILIES = /** @type {const} */ ([
  ['index-full', {}],
  ['plus-small', { small: { enabled: true, maxTokens: 120 } }],
  ['plus-chunks', { small: { enabled: true, maxTokens: 120 }, chunks: { enabled: true, maxTokensPerFile: 60 } }],
  [
    'plus-rag',
    {
      small: { enabled: true, maxTokens: 120 },
      chunks: { enabled: true, maxTokensPerFile: 60 },
      rag: { enabled: true, publish: true, maxTokens: 40 },
    },
  ],
]);

/**
 * @param {string} mode
 * @param {readonly string[]} locales
 * @param {object} corpus
 */
function matrixInput(mode, locales, corpus) {
  return {
    config: resolveConfig({ corpus: { ...corpus, manifest: { enabled: true } }, i18n: { indexes: /** @type {any} */ (mode) } }),
    pages: locales.flatMap(localePages),
    siteMeta,
    origin: ORIGIN,
    base: '/docs',
    i18n: i18nFor([...locales]),
  };
}

/** @param {string} text */
function digest(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/** @param {any} value */
function show(value) {
  return value === undefined ? '-' : JSON.stringify(value);
}

/** Render a plan as one readable text block: artifacts and diagnostics in order, then the manifest. */
function describePlan(/** @type {any} */ plan) {
  const lines = ['# artifacts'];
  for (const artifact of plan.artifacts) {
    lines.push(
      [
        artifact.pathname,
        `kind=${artifact.kind}`,
        `locale=${show(artifact.locale)}`,
        `section=${show(artifact.section)}`,
        `part=${show(artifact.part)}`,
        `tokens=${artifact.tokenCount}`,
        `source=${show(artifact.sourcePathname)}`,
        ...('pageIds' in artifact ? [`pageIds=${show(artifact.pageIds)}`] : []),
        `contents=${digest(artifact.contents)}`,
      ].join(' '),
    );
  }
  lines.push('# diagnostics');
  for (const diagnostic of plan.diagnostics) {
    lines.push([diagnostic.code, diagnostic.severity, `pathname=${show(diagnostic.pathname)}`, `details=${show(diagnostic.details)}`, `message=${diagnostic.message}`].join(' '));
  }
  lines.push('# rag records');
  for (const record of plan.ragRecords ?? []) {
    lines.push(`${record.id} ${record.kind} tokens=${record.tokenCount} fallback=${show(record.tokenizerFallback)}`);
  }
  lines.push(`# tokenizer ${show(plan.tokenizer)}`);
  lines.push('# manifest');
  lines.push(plan.manifestText ?? '(none)');
  return `${lines.join('\n')}\n`;
}

/** Recording cache hooks that always produce, so plans stay identical to uncached ones. */
function recordingHooks() {
  /** @type {Array<{ hook: string; identity: unknown; label: string }>} */
  const calls = [];
  return {
    calls,
    hooks: {
      /** @param {any} identity @param {() => string} produce */
      cachedText: async (identity, produce) => {
        calls.push({ hook: 'cachedText', identity, label: `${identity.kind} ${identity.pathname}` });
        return produce();
      },
      /** @param {any} identity @param {() => any} produce */
      cachedChunks: (identity, produce) => {
        calls.push({ hook: 'cachedChunks', identity, label: `pages=${identity.pages.map((/** @type {any} */ item) => item.id).join(',')}` });
        return produce();
      },
      /** @param {any} identity @param {() => any} produce */
      cachedRag: (identity, produce) => {
        calls.push({ hook: 'cachedRag', identity, label: `pages=${identity.pages.map((/** @type {any} */ item) => item.pathname).join(',')}` });
        return produce();
      },
      /** @param {any} tokenizer @param {string} text @param {unknown} options @param {() => Promise<number>} count */
      cachedCount: (tokenizer, text, options, count) => {
        calls.push({ hook: 'cachedCount', identity: { tokenizer, options }, label: `${tokenizer.name} ${digest(text)}` });
        return count();
      },
    },
  };
}

/** Serialize with explicit `undefined` so the presence of a key is pinned too. */
function stableJson(/** @type {unknown} */ value) {
  return `${JSON.stringify(value, (_key, item) => (item === undefined ? '<undefined>' : item), 2)}\n`;
}

describe('unversioned corpus plan matrix', () => {
  for (const mode of MODES) {
    for (const [localeName, locales] of LOCALE_SETS) {
      for (const [familyName, corpus] of FAMILIES) {
        const cell = `${mode}-${localeName}-${familyName}`;
        test(cell, async () => {
          const plan = await planCorpusArtifacts(matrixInput(mode, locales, corpus));
          await expect(describePlan(plan)).toMatchFileSnapshot(`${SNAPSHOTS}/${cell}.txt`);
        });
      }
    }
  }
});

describe('unversioned corpus plan restart', () => {
  const corpus = FAMILIES[3][1];
  const base = () => ({ ...matrixInput('both', ['en', 'fr'], corpus), tokenizerProbed: true });

  /** The plan a count failure must reproduce: built-in tokenizer, fallback reason `count`. */
  async function reference() {
    const { calls, hooks } = recordingHooks();
    const plan = await planCorpusArtifacts({ ...base(), ...hooks, tokenizerFallback: 'count' });
    return { plan, counts: calls.filter((call) => call.hook === 'cachedCount').length };
  }

  /** @param {number} failAt */
  async function failingPlan(failAt) {
    let calls = 0;
    /** @type {string[]} */
    const texts = [];
    const tokenizer = {
      apiVersion: 1,
      name: 'custom',
      version: '1',
      approximate: false,
      /** @param {string} text */
      count(text) {
        calls++;
        texts.push(text);
        if (calls === failAt) throw new Error('private diagnostic');
        return countApproximateTokens(text);
      },
    };
    const recorded = recordingHooks();
    const plan = await planCorpusArtifacts({ ...base(), ...recorded.hooks, tokenizer });
    const byName = (/** @type {string} */ name) => recorded.calls.filter((call) => call.hook === 'cachedCount' && call.label.startsWith(`${name} `)).length;
    return { plan, calls, failingText: texts[failAt - 1], custom: byName('custom'), builtin: byName('astro-aeo-approx') };
  }

  test('the reference plan makes a fixed number of count calls', async () => {
    const { counts } = await reference();
    expect(counts).toBe(131);
  });

  test.each([
    // The first count: the per-locale `/en/llms.txt` text never survives.
    ['early', 1, '# Example\n\n> Corpus fixture\n\n## Home\n\n- [Home en]'],
    // Inside the chunk stage: a chunk candidate of the French guide section.
    ['in chunks', 60, '# Guide fr\n\nURL: https://example.test/fr/guide\n\nEvery page'],
    // The last companion token count, which the manifest page records read.
    ['in companions', 77, '# Guide fr\n\nInstall the package'],
    // Inside the RAG records.
    ['in rag', 100, 'Builds and request-time middleware'],
  ])('restarts with the built-in tokenizer when count fails %s (call %i)', async (_name, failAt, prefix) => {
    const { plan: expected, counts } = await reference();
    const failed = await failingPlan(failAt);
    expect(failed.failingText.startsWith(prefix)).toBe(true);
    expect({ failedAttempt: failed.calls, custom: failed.custom, builtin: failed.builtin }).toEqual({ failedAttempt: failAt, custom: failAt, builtin: counts });
    expect(failed.plan.artifacts).toEqual(expected.artifacts);
    expect(failed.plan.diagnostics).toEqual(expected.diagnostics);
    expect(failed.plan.diagnostics.filter((diagnostic) => diagnostic.code === 'corpus-tokenizer-fallback')).toEqual([
      {
        code: 'corpus-tokenizer-fallback',
        severity: 'warning',
        message: 'The configured tokenizer failed; the complete corpus plan was restarted with astro-aeo-approx@1.',
      },
    ]);
    expect(failed.plan.manifestText).toBe(expected.manifestText);
    expect(failed.plan.tokenizer).toEqual({ name: 'astro-aeo-approx', version: '1', approximate: true });
    expect(failed.plan.ragRecords?.length).toBeGreaterThan(0);
    for (const record of failed.plan.ragRecords ?? []) expect(record.tokenizerFallback).toEqual({ reason: 'count' });
    expect(failed.plan.ragRecords).toEqual(expected.ragRecords);
  });
});

describe('unversioned corpus plan cache hooks', () => {
  for (const mode of /** @type {const} */ (['auto', 'both'])) {
    test(`calls the cache hooks in a fixed order (${mode}, two locales)`, async () => {
      const { calls, hooks } = recordingHooks();
      const plain = await planCorpusArtifacts(matrixInput(mode, ['en', 'fr'], FAMILIES[3][1]));
      const plan = await planCorpusArtifacts({ ...matrixInput(mode, ['en', 'fr'], FAMILIES[3][1]), ...hooks });
      expect(plan).toEqual(plain);
      await expect(`${calls.map((call) => `${call.hook} ${call.label}`).join('\n')}\n`).toMatchFileSnapshot(`${SNAPSHOTS}/hooks-${mode}-sequence.txt`);
      const text = calls.filter((call) => call.hook === 'cachedText');
      const index = text.find((call) => call.label === 'index /en/llms.txt');
      const directory = text.find((call) => call.label === 'index /llms.txt');
      const chunk = calls.find((call) => call.hook === 'cachedChunks');
      const rag = calls.find((call) => call.hook === 'cachedRag');
      await expect(stableJson({ index: index?.identity, directory: directory?.identity, chunk: chunk?.identity, rag: rag?.identity })).toMatchFileSnapshot(`${SNAPSHOTS}/hooks-${mode}-identities.txt`);
    });
  }
});

describe('unversioned corpus plan edges', () => {
  test('returns early when a group lacks a concrete locale', async () => {
    const pages = [{ ...localePages('en')[0], locale: null, language: null }, localePages('fr')[0]];
    const plan = await planCorpusArtifacts({ ...matrixInput('both', ['en', 'fr'], {}), pages });
    expect(plan).toEqual({
      artifacts: [],
      manifest: undefined,
      tokenizer: undefined,
      diagnostics: [
        {
          code: 'corpus-locale-required',
          severity: 'error',
          message: 'i18n.indexes "both" requires a concrete locale for every corpus page.',
        },
      ],
    });
  });

  test('reports a manifest without a site origin', async () => {
    const plan = await planCorpusArtifacts({ ...matrixInput('auto', ['en'], {}), origin: '' });
    expect(plan.artifacts.map((artifact) => artifact.pathname)).toEqual(['/llms.txt', '/llms-full.txt']);
    expect(plan.manifest).toBeUndefined();
    expect(plan.diagnostics).toEqual([
      {
        code: 'corpus-manifest-origin-missing',
        severity: 'error',
        message: 'A corpus manifest requires a stable site origin.',
      },
    ]);
  });

  const NO_ELIGIBLE_MANIFEST = {
    code: 'corpus-manifest-no-eligible-pages',
    severity: 'info',
    message:
      '1 corpus manifest was not written because no page in its scope is eligible for the corpus (noindex, no-llms, no-llms-full or excluded from the corpus), or because a rag:record hook dropped every record of a RAG file that the host manifest needs as a canonical artifact (archive manifests of versions are cut from it).',
    details: { pathnames: ['/llms/manifest.json'] },
  };

  // With the default `pages.respectNoindex`, a noindex page never reaches the planner, so an
  // all-noindex site plans an empty inventory. Opted-out pages reach it and are not eligible.
  const optedOut = (/** @type {any} */ entry) => ({ ...entry, aeoTokens: ['no-llms', 'no-llms-full'], directives: { ...entry.directives, includeInLlms: false, includeInLlmsFull: false } });
  describe.each(MODES)('without an eligible page (%s)', (mode) => {
    test.each([
      ['every page noindex', () => []],
      ['every page opted out', (/** @type {any[]} */ pages) => pages.map(optedOut)],
    ])('%s: no manifest, one info and no error', async (_name, pagesOf) => {
      const request = matrixInput(mode, ['en', 'fr'], {});
      const plan = await planCorpusArtifacts({ ...request, pages: pagesOf(request.pages) });
      expect(plan.manifest).toBeUndefined();
      expect(plan.manifestText).toBeUndefined();
      expect(plan.diagnostics).toEqual([NO_ELIGIBLE_MANIFEST]);

      const withRag = matrixInput(mode, ['en', 'fr'], { rag: { enabled: true, publish: true } });
      const ragPlan = await planCorpusArtifacts({ ...withRag, pages: pagesOf(withRag.pages) });
      expect(ragPlan.manifest).toBeUndefined();
      expect(ragPlan.artifacts.some((artifact) => artifact.kind === 'rag')).toBe(false);
      // Locale families plan one RAG file per host-local locale, and there is none to skip.
      const skippedRag = mode === 'locale' ? [] : ['rag-no-eligible-pages info'];
      expect(ragPlan.diagnostics.map((diagnostic) => `${diagnostic.code} ${diagnostic.severity}`)).toEqual([...skippedRag, 'corpus-manifest-no-eligible-pages info']);
    });
  });

  test('reports a manifest when an active locale has no canonical artifact', async () => {
    // Eligible pages without a canonical artifact are a misconfiguration: the error stays.
    // A topology narrower than this host's locales puts both on the legacy root,
    // which claims only the first locale.
    const plan = await planCorpusArtifacts({ ...matrixInput('global', ['en', 'fr'], {}), topologyLocaleCount: 1 });
    expect(plan.artifacts.map((artifact) => `${artifact.pathname} ${artifact.locale}`)).toEqual(['/llms.txt en', '/llms-full.txt en']);
    expect(plan.manifest).toBeUndefined();
    expect(plan.diagnostics).toEqual([
      {
        code: 'corpus-manifest-canonical-missing',
        severity: 'error',
        message: 'No canonical corpus artifact exists for every active locale.',
      },
    ]);
  });

  // Eligibility is a page-level fact. Indexable pages that a configuration choice keeps out of
  // every enabled family are eligible, so a manifest without a canonical artifact stays an error.
  test.each([
    ['no companion and only llms.txt on', { markdown: { enabled: false }, corpus: { full: { enabled: false } } }],
    ['llms.txt off and llms-full.txt in index mode without a homepage', { corpus: { index: { enabled: false }, full: { mode: 'index' } } }],
  ])('eligible pages that no enabled family covers keep the error (%s)', async (_name, options) => {
    const pages = localePages('en').filter((entry) => entry.pathname !== '/en/');
    const plan = await planCorpusArtifacts({ ...matrixInput('global', ['en'], {}), pages, config: resolveConfig({ ...options, corpus: { ...options.corpus, manifest: { enabled: true } } }) });
    expect(plan.manifest).toBeUndefined();
    expect(plan.diagnostics).toEqual([
      {
        code: 'corpus-manifest-canonical-missing',
        severity: 'error',
        message: 'No canonical corpus artifact exists for every active locale.',
      },
    ]);
  });

  // The page-level check only adds to an empty scope: pages an enabled family still lists keep
  // their manifest, though they fail it. `llms.txt` lists a page opted out of llms-full.txt alone,
  // and a page kept with `index: false` (an authored directive, or noindex with
  // `pages.respectNoindex: false`): only RAG reads that directive.
  test.each([
    ['every page opted out of llms-full.txt alone', (/** @type {any} */ entry) => ({ ...entry, aeoTokens: ['no-llms-full'] })],
    ['every page index: false', (/** @type {any} */ entry) => ({ ...entry, directives: { ...entry.directives, index: false } })],
  ])('pages listed by an enabled family keep the manifest though none passes the page-level check (%s)', async (_name, change) => {
    const request = matrixInput('global', ['en'], {});
    const pages = request.pages.map(change);
    const plan = await planCorpusArtifacts({ ...request, pages });
    expect(plan.diagnostics).toEqual([]);
    expect(plan.manifest.locales.map((/** @type {any} */ locale) => locale.canonicalArtifact)).toEqual(['/docs/llms.txt']);
    expect(plan.manifest.pages.map((/** @type {any} */ record) => record.id)).toEqual(['/en/', '/en/guide']);
  });
});
