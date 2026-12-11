// @ts-check
// The host-local corpus manifest of an unversioned plan, built after the
// tokenizer transaction from its artifacts and companion token counts.
import { createCorpusManifest } from './corpus-manifest.js';
import { corpusPageIdentity } from '../page/page-identity.js';
import { renderMarkdownDocument } from '../markdown/markdown-doc.js';
import { withBase } from '../../base/shared/base-path.js';
import { finding, hasCorpusEligiblePage, manifestNoEligiblePagesFinding, manifestSections, selectCanonicalArtifact } from './plan-helpers.js';

/** @typedef {import('./plan-text.js').CorpusScope} CorpusScope */
/** @typedef {import('./plan-text.js').PlanDiagnostics} PlanDiagnostics */

/**
 * Build the manifest when `corpus.manifest` is enabled. A missing origin or
 * canonical artifact pushes an error onto `diagnostics` and yields no manifest.
 * A scope with no eligible page (a page-level fact, whatever the configuration)
 * has nothing to describe: it yields no manifest and one
 * `corpus-manifest-no-eligible-pages` info instead of the error.
 * @param {CorpusScope} scope
 * @param {{ result: { artifacts: import('./corpus-artifacts.js').CorpusTextArtifact[]; pageTokenCounts: Map<string, number> }; tokenizer: import('./plan-text.js').TokenizerIdentity }} planned
 * @param {'preflight'|'count'|undefined} tokenizerFallback
 * @param {PlanDiagnostics} diagnostics
 */
export async function buildCorpusManifest(scope, planned, tokenizerFallback, diagnostics) {
  const { input, origin, mode, locales, participatingPages, topologyLocaleCount, hasCompanion } = scope;
  let manifest;
  if (input.config.corpus.manifest.enabled) {
    if (!origin) {
      diagnostics.push(finding('corpus-manifest-origin-missing', 'error', 'A corpus manifest requires a stable site origin.'));
    } else if (locales.length === 0 && !hasCorpusEligiblePage(participatingPages)) {
      // Every page is noindex, opted out or excluded: no canonical artifact can
      // exist, and that is not a misconfiguration (a noindex staging site).
      // Eligible pages that the enabled families leave out are one, so the
      // check reads the pages, not the families: the error below stays.
      diagnostics.push(manifestNoEligiblePagesFinding(['/llms/manifest.json']));
    } else if (planned.result.artifacts.length === 0) {
      diagnostics.push(finding('corpus-manifest-canonical-missing', 'error', 'The enabled corpus families produced no canonical artifact.'));
    } else {
      const localeRecords = locales.flatMap((locale) => {
        // The shared global artifact is selected against every active locale,
        // including those routed to other domains: a host carrying a single
        // locale still serves the shared root artifact and must claim it.
        const canonical = selectCanonicalArtifact(locale.locale, planned.result.artifacts, mode, topologyLocaleCount);
        return canonical
          ? [
              {
                origin,
                locale: locale.locale,
                language: locale.language,
                canonicalArtifact: withBase(canonical.pathname, input.base),
              },
            ]
          : [];
      });
      if (localeRecords.length !== locales.length || localeRecords.length === 0) {
        diagnostics.push(finding('corpus-manifest-canonical-missing', 'error', 'No canonical corpus artifact exists for every active locale.'));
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
                markdownUrl: companion ? (page.markdownUrl ?? new URL(page.mdHref, origin).href) : null,
                locale: locale.locale,
                language: locale.language,
                section: section.title,
                tokenCount: companion ? (planned.result.pageTokenCounts.get(`${identity}\0${locale.locale ?? ''}`) ?? 0) : null,
                sourceStrategy: page.source?.strategy ?? 'rendered',
                ...(page.lastModified ? { modified: page.lastModified } : {}),
                ...(page.version ? { version: page.version } : {}),
                ...(page.versionGroup ? { versionGroup: page.versionGroup } : {}),
                ...(page.alternates?.some((/** @type {any} */ alternate) => alternate.kind === 'version') ? { versionAlternates: page.alternates.filter((/** @type {any} */ alternate) => alternate.kind === 'version') } : {}),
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
            sourcePathname: artifact.sourcePathname ? withBase(artifact.sourcePathname, input.base) : null,
            contents: artifact.contents,
          })),
        });
      }
    }
  }
  return manifest;
}
