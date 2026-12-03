// @ts-check
import { planRagRecords } from './rag/rag-records.js';
import { finishRagPlan } from './rag/rag-plan.js';
import { planVersionCorpus } from './versions/version-corpus.js';
export { chunkTopology, isPotentialCorpusArtifactPath } from './corpus-topology.js';
import { planSectionChunks } from './corpus-plan.js';
import { createCorpusManifest, serializeCorpusManifest } from './corpus-manifest.js';
import { corpusPageIdentity } from '../page/page-identity.js';
import { CorpusTokenizerError, runCorpusPlanWithTokenizer } from './corpus-tokenizer.js';
import { normalizeOrigin } from '../shared/locale.js';
import { renderMarkdownDocument } from '../markdown/markdown-doc.js';
import { hasMarkdownCompanion } from '../markdown/markdown-companion.js';
import { withBase } from '../shared/base-path.js';
import {
  finding,
  localeGroups,
  manifestSections,
  selectCanonicalArtifact,
} from './plan-helpers.js';
export { localeGroups } from './plan-helpers.js';
import { createTextAdder } from './plan-text.js';
import {
  addLocaleAliases,
  countCompanionTokens,
  planChunks,
  planIndexAndFull,
  planRagFamily,
  planSmall,
} from './plan-families.js';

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
 *   tokenContext?: { tokenizer: { name: string; version: string; approximate: boolean }; count: (text: string) => Promise<number> };
 *   deferEmptyManifest?: boolean;
 *   pages: any[];
 *   config: import('../index.js').ResolvedAstroAeoConfig;
 *   siteMeta: { name: string; description: string };
 *   origin: string;
 *   base: string;
 *   i18n?: import('../shared/locale.js').LocaleSnapshot;
 *   tokenizer?: unknown;
 *   tokenizerOptions?: unknown;
 *   tokenizerProbed?: boolean;
 *   tokenizerFallback?: 'preflight'|'count';
 *   cachedCount?: import('./corpus-tokenizer.js').CachedTokenCount;
 *   cachedRag?: (identity: unknown, produce: () => ReturnType<typeof planRagRecords>) => ReturnType<typeof planRagRecords>;
 *   cachedText?: (identity: unknown, produce: () => string) => Promise<string>;
 *   cachedChunks?: (identity: unknown, produce: () => ReturnType<typeof planSectionChunks>) => ReturnType<typeof planSectionChunks>;
 *   requestTime?: boolean;
 *   note?: string;
 * }} input
 * @returns {Promise<{ artifacts: CorpusTextArtifact[]; ragRecords?: import('../index.js').RagRecordV1[]; manifest?: any; manifestText?: string; manifests?: Array<{ pathname: string; manifest: any; contents: string }>; diagnostics: Array<{ code: string; severity: 'info'|'warning'|'error'; message: string; pathname?: string; details?: unknown }>; tokenizer?: { name: string; version: string; approximate: boolean } }>}
 */
export async function planCorpusArtifacts(input) {
  if (input.config.corpus.rag.enabled && !normalizeOrigin(input.origin)) {
    // Record identity and metadata need absolute canonical URLs, which a build
    // without an Astro site cannot supply. Plan every other family without RAG.
    const plan = await planCorpusArtifacts({ ...input, config: { ...input.config,
      corpus: { ...input.config.corpus, rag: { ...input.config.corpus.rag, enabled: false } } } });
    return { ...plan, diagnostics: [...plan.diagnostics, finding('corpus-rag-origin-missing', 'error',
      'RAG records require a stable site origin; set Astro site to generate them.')] };
  }
  const plan = input.config.corpus.versions ? await planVersionCorpus(input) : await planUnversionedCorpus(input);
  if (input.deferRagHooks) return plan;
  try { return await finishRagPlan(plan, input); }
  catch (error) {
    if (!(error instanceof CorpusTokenizerError) || input.tokenizer === undefined) throw error;
    // A metadata replacement can make serialized JSONL fail a custom counter
    // after the raw record transaction. Restart every family/version, not just
    // the JSONL counts, so no manifest can mix tokenizer identities.
    const fallbackInput = { ...input, tokenizer: undefined, tokenContext: undefined,
      tokenizerFallback: /** @type {const} */ ('count') };
    const fallback = input.config.corpus.versions
      ? await planVersionCorpus(fallbackInput) : await planUnversionedCorpus(fallbackInput);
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
  const participatingPages = allParticipatingPages.filter((page) =>
    !origin || !page.origin || normalizeOrigin(page.origin) === origin);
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
  const requiresConcreteLocale = mode === 'locale' || mode === 'both' ||
    (mode === 'auto' && topologyLocaleCount > 1);
  if (requiresConcreteLocale && unresolvedLocaleGroup) {
    diagnostics.push(finding(
      'corpus-locale-required',
      'error',
      `i18n.indexes "${mode}" requires a concrete locale for every corpus page.`,
    ));
    return { artifacts: [], manifest: undefined, diagnostics, tokenizer: undefined };
  }

  const oneLocale = topologyLocaleCount <= 1;
  const legacyRoot = oneLocale && (mode === 'auto' || mode === 'global');
  const localeFamilies = mode === 'locale' || mode === 'both' || (mode === 'auto' && !oneLocale);
  /** @type {CorpusScope} */
  const scope = Object.freeze({ input, origin, mode, allLocales, locales, participatingPages, topologyLocaleCount,
    oneLocale, legacyRoot, localeFamilies, hasCompanion });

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
      const pageTokenCounts = await countCompanionTokens(scope, run);
      const rag = await planRagFamily(scope, run, diagnostics);
      return { artifacts, tokenizer, pageTokenCounts, ragRecords: rag?.records.map((record) => ({ ...record })) };
    };
  const planned = input.tokenContext
    ? { result: await producePlan(input.tokenContext), tokenizer: input.tokenContext.tokenizer }
    : await runCorpusPlanWithTokenizer(input.tokenizer, input.tokenizerOptions, producePlan,
      { skipProbe: input.tokenizerProbed === true, cachedCount: input.cachedCount });

  const tokenizerFallback = planned.fallback?.reason ?? input.tokenizerFallback ??
    (input.config.corpus.tokenizer && input.tokenizer === undefined ? 'preflight' : undefined);
  if (tokenizerFallback) {
    diagnostics.push(finding(
      'corpus-tokenizer-fallback',
      'warning',
      'The configured tokenizer failed; the complete corpus plan was restarted with astro-aeo-approx@1.',
    ));
  }

  if (tokenizerFallback) for (const record of planned.result.ragRecords ?? []) record.tokenizerFallback = { reason: tokenizerFallback };

  let manifest;
  if (input.config.corpus.manifest.enabled) {
    if (!origin) {
      diagnostics.push(finding(
        'corpus-manifest-origin-missing',
        'error',
        'A corpus manifest requires a stable site origin.',
      ));
    } else if (planned.result.artifacts.length === 0) {
      diagnostics.push(finding(
        'corpus-manifest-canonical-missing',
        'error',
        'The enabled corpus families produced no canonical artifact.',
      ));
    } else {
      const localeRecords = locales.flatMap((locale) => {
        // The shared global artifact is selected against every active locale,
        // including those routed to other domains: a host carrying a single
        // locale still serves the shared root artifact and must claim it.
        const canonical = selectCanonicalArtifact(
          locale.locale,
          planned.result.artifacts,
          mode,
          topologyLocaleCount,
        );
        return canonical
          ? [{
              origin,
              locale: locale.locale,
              language: locale.language,
              canonicalArtifact: withBase(canonical.pathname, input.base),
            }]
          : [];
      });
      if (localeRecords.length !== locales.length || localeRecords.length === 0) {
        diagnostics.push(finding(
          'corpus-manifest-canonical-missing',
          'error',
          'No canonical corpus artifact exists for every active locale.',
        ));
      } else {
        /** @type {Map<string, string[]>} */
        const chunksByPage = new Map();
        for (const artifact of planned.result.artifacts.filter((item) => item.kind === 'chunk')) {
          for (const id of artifact.pageIds ?? []) {
            const key = `${corpusPageIdentity({ origin, id })}\0${artifact.locale ?? ''}`;
            const paths = chunksByPage.get(key) ?? [];
            paths.push(withBase(artifact.pathname, input.base));
            chunksByPage.set(key, paths);
          }
        }
        /** @type {any[]} */
        const pageRecords = [];
        for (const locale of locales) {
          for (const section of manifestSections(locale.pages, input.config)) {
            for (const page of section.pages) {
              const companion = hasCompanion(page);
              const identity = corpusPageIdentity(page);
              // Page records are stamped with the site origin, and so is the chunk map.
              // Most pages carry no origin of their own, so the page identity used for
              // token counts cannot double as the chunk key. The key is also scoped by
              // locale: chunks are planned per locale group, so two pages sharing a
              // pathname across locales must not be credited with each other's chunks.
              const chunkIdentity = `${corpusPageIdentity({ origin, id: page.id })}\0${locale.locale ?? ''}`;
              const published = companion ? renderMarkdownDocument(page, input.config) : null;
              pageRecords.push({
                origin,
                id: page.id,
                canonicalUrl: page.canonicalUrl ?? page.url,
                markdownUrl: companion
                  ? (page.markdownUrl ?? new URL(page.mdHref, origin).href)
                  : null,
                locale: locale.locale,
                language: locale.language,
                section: section.title,
                tokenCount: companion
                  ? (planned.result.pageTokenCounts.get(`${identity}\0${locale.locale ?? ''}`) ?? 0)
                  : null,
                sourceStrategy: page.source?.strategy ?? 'rendered',
                ...(page.lastModified ? { modified: page.lastModified } : {}),
                ...(page.version ? { version: page.version } : {}),
                ...(page.versionGroup ? { versionGroup: page.versionGroup } : {}),
                ...(page.alternates?.some((/** @type {any} */ alternate) => alternate.kind === 'version')
                  ? { versionAlternates: page.alternates.filter((/** @type {any} */ alternate) => alternate.kind === 'version') } : {}),
                chunks: chunksByPage.get(chunkIdentity) ?? [],
                markdown: published,
              });
            }
          }
        }
        manifest = await createCorpusManifest({
          origin,
          base: input.base || '/',
          tokenizer: planned.tokenizer,
          ...(tokenizerFallback ? { tokenizerFallback: { reason: tokenizerFallback } } : {}),
          locales: localeRecords,
          pages: pageRecords,
          artifacts: planned.result.artifacts.map((artifact) => ({
            origin,
            pathname: withBase(artifact.pathname, input.base),
            kind: artifact.kind,
            locale: artifact.locale,
            section: artifact.section,
            part: artifact.part,
            tokenCount: artifact.tokenCount,
            encoding: 'identity',
            sourcePathname: artifact.sourcePathname
              ? withBase(artifact.sourcePathname, input.base)
              : null,
            contents: artifact.contents,
          })),
        });
      }
    }
  }

  return {
    artifacts: planned.result.artifacts,
    ...(planned.result.ragRecords ? { ragRecords: planned.result.ragRecords } : {}),
    ...(manifest ? { manifest, manifestText: serializeCorpusManifest(manifest) } : {}),
    diagnostics,
    tokenizer: planned.tokenizer,
  };
}
