// @ts-check
import { finishRagPlan } from './rag/rag-plan.js';
import { planVersionCorpus } from './versions/version-corpus.js';
export { chunkTopology, isPotentialCorpusArtifactPath } from './corpus-topology.js';
import { serializeCorpusManifest } from './corpus-manifest.js';
import { CorpusTokenizerError, runCorpusPlanWithTokenizer } from './corpus-tokenizer.js';
import { normalizeOrigin } from '../../base/shared/locale.js';
import { hasMarkdownCompanion } from '../markdown/markdown-companion.js';
import { finding, localeGroups } from './plan-helpers.js';
export { localeGroups } from './plan-helpers.js';
import { createTextAdder } from './plan-text.js';
import { addLocaleAliases, countCompanionTokens, planChunks, planIndexAndFull, planRagFamily, planSmall } from './plan-families.js';
import { buildCorpusManifest } from './plan-manifest.js';

/** @typedef {import('./plan-text.js').CorpusScope} CorpusScope */
/** @typedef {import('./plan-text.js').PlanRun} PlanRun */

/**
 * @typedef {object} CorpusTextArtifact
 * @property {string} pathname
 * @property {'index'|'full'|'small'|'chunk'|'alias'|'rag'} kind
 * @property {string} [version]
 * @property {string|null} locale
 * @property {string|null} section
 * @property {number|null} part
 * @property {number} tokenCount
 * @property {string} contents
 * @property {string|null} sourcePathname
 * @property {string[]} [pageIds]
 */

/**
 * Plan every logical (uncompressed) corpus artifact with no filesystem or Node
 * dependencies. Build output may add gzip siblings after this step; middleware
 * serves these exact strings and relies on transport compression.
 *
 * @param {{
 *   ragHook?: import('./rag/rag-plan.js').RagHook;
 *   deferRagHooks?: boolean;
 *   topologyLocaleCount?: number;
 *   artifactVersion?: { version: string; current: string };
 *   tokenContext?: { tokenizer: { name: string; version: string; approximate: boolean }; count: import('./corpus-tokenizer.js').CorpusCount };
 *   deferEmptyManifest?: boolean;
 *   pages: any[];
 *   config: import('../../entries/index.js').ResolvedAstroAeoConfig;
 *   siteMeta: { name: string; description: string };
 *   origin: string;
 *   base: string;
 *   i18n?: import('../../base/shared/locale.js').LocaleSnapshot;
 *   tokenizer?: unknown;
 *   tokenizerOptions?: unknown;
 *   tokenizerProbed?: boolean;
 *   tokenizerFallback?: 'preflight'|'count';
 *   cachedCount?: import('./corpus-tokenizer.js').CachedTokenCount;
 *   cachedRag?: (identity: unknown, produce: () => ReturnType<typeof import('./rag/rag-records.js').planRagRecords>) => ReturnType<typeof import('./rag/rag-records.js').planRagRecords>;
 *   cachedText?: (identity: unknown, produce: () => string) => Promise<string>;
 *   cachedChunks?: (identity: unknown, produce: () => ReturnType<typeof import('./corpus-plan.js').planSectionChunks>) => ReturnType<typeof import('./corpus-plan.js').planSectionChunks>;
 *   requestTime?: boolean;
 *   note?: string;
 * }} input
 * @returns {Promise<{ artifacts: CorpusTextArtifact[]; ragRecords?: import('../../entries/index.js').RagRecordV1[]; manifest?: any; manifestText?: string; manifests?: Array<{ pathname: string; manifest: any; contents: string }>; diagnostics: Array<{ code: string; severity: 'info'|'warning'|'error'; message: string; pathname?: string; details?: unknown }>; tokenizer?: { name: string; version: string; approximate: boolean } }>}
 */
export async function planCorpusArtifacts(input) {
  if (input.config.corpus.rag.enabled && !normalizeOrigin(input.origin)) {
    // Record identity and metadata need absolute canonical URLs, which a build
    // without an Astro site cannot supply. Plan every other family without RAG.
    const plan = await planCorpusArtifacts({
      ...input,
      config: {
        ...input.config,
        corpus: { ...input.config.corpus, rag: { ...input.config.corpus.rag, enabled: false } },
      },
    });
    return {
      ...plan,
      diagnostics: [...plan.diagnostics, finding('corpus-rag-origin-missing', 'error', 'RAG records require a stable site origin; set Astro site to generate them.')],
    };
  }
  const plan = input.config.corpus.versions ? await planVersionCorpus(input) : await planUnversionedCorpus(input);
  if (input.deferRagHooks) return plan;
  try {
    return await finishRagPlan(plan, input);
  } catch (error) {
    if (!(error instanceof CorpusTokenizerError) || input.tokenizer === undefined) throw error;
    // A metadata replacement can make serialized JSONL fail a custom counter
    // after the raw record transaction. Restart every family/version, not just
    // the JSONL counts, so no manifest can mix tokenizer identities.
    const fallbackInput = {
      ...input,
      tokenizer: undefined,
      tokenContext: undefined,
      tokenizerFallback: /** @type {const} */ ('count'),
    };
    const fallback = input.config.corpus.versions ? await planVersionCorpus(fallbackInput) : await planUnversionedCorpus(fallbackInput);
    return finishRagPlan(fallback, fallbackInput);
  }
}

/** @param {Parameters<typeof planCorpusArtifacts>[0]} input
 * @returns {ReturnType<typeof planCorpusArtifacts>} */
async function planUnversionedCorpus(input) {
  const origin = normalizeOrigin(input.origin) ?? '';
  const mode = input.config.i18n.indexes;
  const allParticipatingPages = input.pages.filter((page) => !page.corpusExcluded);
  const allLocales = localeGroups(allParticipatingPages, input.i18n, input.config);
  const topologyLocaleCount = input.topologyLocaleCount ?? allLocales.length;
  const participatingPages = allParticipatingPages.filter((page) => !origin || !page.origin || normalizeOrigin(page.origin) === origin);
  const locales = localeGroups(participatingPages, input.i18n, input.config);
  /** @type {Array<{ code: string; severity: 'info'|'warning'|'error'; message: string; pathname?: string; details?: unknown }>} */
  const diagnostics = [];
  // A request-time plan lists the companions the middleware serves, on-demand pages included.
  const companionOptions = { requestTime: input.requestTime === true };
  /** @param {any} page */
  const hasCompanion = (page) => hasMarkdownCompanion(page, input.config, companionOptions);

  // Locale-prefixed families spell the locale into a public path, so an
  // unresolved group may only use the legacy root layout: alone in auto mode.
  // Any other sharing of concrete and unresolved groups is an explicit error
  // rather than a public `/null/` directory.
  // Evaluate against `allLocales`, the same complete set that drives topology
  // selection below. Checking only host-local groups lets a multi-origin `auto`
  // build take the locale-family path while this host's sole group is
  // unresolved, which spells `null` into a public `/null/` directory.
  const unresolvedLocaleGroup = allLocales.some((locale) => locale.locale === null);
  const requiresConcreteLocale = mode === 'locale' || mode === 'both' || (mode === 'auto' && topologyLocaleCount > 1);
  if (requiresConcreteLocale && unresolvedLocaleGroup) {
    diagnostics.push(finding('corpus-locale-required', 'error', `i18n.indexes "${mode}" requires a concrete locale for every corpus page.`));
    return { artifacts: [], manifest: undefined, diagnostics, tokenizer: undefined };
  }

  const oneLocale = topologyLocaleCount <= 1;
  const legacyRoot = oneLocale && (mode === 'auto' || mode === 'global');
  const localeFamilies = mode === 'locale' || mode === 'both' || (mode === 'auto' && !oneLocale);
  /** @type {CorpusScope} */
  const scope = Object.freeze({
    input,
    origin,
    mode,
    allLocales,
    locales,
    participatingPages,
    topologyLocaleCount,
    oneLocale,
    legacyRoot,
    localeFamilies,
    hasCompanion,
  });

  /** @param {NonNullable<typeof input.tokenContext>} context */
  const producePlan = async ({ tokenizer, count }) => {
    diagnostics.length = 0; // A failed tokenizer transaction must not retain partial-plan warnings.
    /** @type {CorpusTextArtifact[]} */
    const artifacts = [];
    const addText = createTextAdder(scope, artifacts, count);
    /** @type {PlanRun} */
    const run = { artifacts, tokenizer, count, addText };
    await planIndexAndFull(scope, run);
    await planSmall(scope, run, diagnostics);
    await planChunks(scope, run, diagnostics);
    addLocaleAliases(scope, run);
    // The manifest is the only reader of companion counts; counting them
    // without it costs a tokenizer call per page and can force a fallback.
    const pageTokenCounts = input.config.corpus.manifest.enabled ? await countCompanionTokens(scope, run) : new Map();
    const rag = await planRagFamily(scope, run, diagnostics);
    return {
      artifacts,
      tokenizer,
      pageTokenCounts,
      ragRecords: rag?.records.map((record) => ({ ...record })),
    };
  };
  const planned = input.tokenContext
    ? { result: await producePlan(input.tokenContext), tokenizer: input.tokenContext.tokenizer }
    : await runCorpusPlanWithTokenizer(input.tokenizer, input.tokenizerOptions, producePlan, {
        skipProbe: input.tokenizerProbed === true,
        cachedCount: input.cachedCount,
      });

  const tokenizerFallback = planned.fallback?.reason ?? input.tokenizerFallback ?? (input.config.corpus.tokenizer && input.tokenizer === undefined ? 'preflight' : undefined);
  if (tokenizerFallback) {
    // Only a count failure restarts a plan; a preflight failure plans once with the built-in tokenizer.
    const message = tokenizerFallback === 'count' ? 'The configured tokenizer failed; the complete corpus plan was restarted with astro-aeo-approx@1.' : 'The configured tokenizer failed preflight; the corpus was planned with astro-aeo-approx@1.';
    diagnostics.push(finding('corpus-tokenizer-fallback', 'warning', message));
  }

  if (tokenizerFallback) for (const record of planned.result.ragRecords ?? []) record.tokenizerFallback = { reason: tokenizerFallback };

  const manifest = await buildCorpusManifest(scope, planned, tokenizerFallback, diagnostics);

  return {
    artifacts: planned.result.artifacts,
    ...(planned.result.ragRecords ? { ragRecords: planned.result.ragRecords } : {}),
    ...(manifest ? { manifest, manifestText: serializeCorpusManifest(manifest) } : {}),
    diagnostics,
    tokenizer: planned.tokenizer,
  };
}
