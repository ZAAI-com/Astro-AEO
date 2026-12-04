// @ts-check
import { cachedStage } from '../../cache/stage-cache.js';
import { siteScopeUrl } from '../../shared/html/canonical.js';
import { enrichHtmlHead, stripAeoHeadMarkers } from '../../semantic/head.js';
import { catalogBreadcrumbTrail } from '../../semantic/catalog-breadcrumbs.js';
import {
  applySemanticGraphPatch,
  reconcileSemanticEnvelope,
  removeManagedGraph,
  sameSemanticEntities,
} from '../../semantic/semantic-envelope.js';
import { isGraphEnvelope, isPageRecord } from '../../plugins/plugin-validation.js';
import { uniqueDiagnostics } from '../../shared/diagnostics.js';

/** @typedef {import('./context.js').BuildContext} BuildContext */
/** @typedef {Extract<ReturnType<typeof reconcileSemanticEnvelope>, { valid: true }>} ReconciledEnvelope */

/**
 * Build each page's semantic graph and managed head, and register the
 * `semantic-head` transform the writer replays at commit. Updates `pages` in
 * place, as the build always has, and returns the pages with a corpus graph.
 * @param {BuildContext} ctx
 * @param {import('./pages.js').BuildPages} pages
 * @param {Awaited<ReturnType<typeof import('./catalogs.js').loadBuildCatalogPages>>['catalogPages']} catalogPages
 * @param {ReturnType<typeof import('./writer.js').createBuildWriter>} writer
 */
export async function stageSemanticGraphs(ctx, pages, catalogPages, writer) {
  const { config, env, processingCache } = ctx;
  /** @type {{ page: import('../../index.js').AeoPageRecord; graph: import('../../schema.js').AeoGraph }[]} */
  const semanticPages = [];
  if (env.pluginDispatcher) {
    for (let index = 0; index < pages.length; index++) {
      const page = pages[index];
      const {
        htmlPath: _htmlPath,
        mdPath: _mdPath,
        _generatedVersionAlternates: _generated,
        ...publicPage
      } = /** @type {typeof page & { _generatedVersionAlternates?: unknown }} */ (page);
      // Astro exposes prerendered status pages as ordinary build pages. They
      // remain eligible for an explicit AeoHead decision, but must never gain
      // the default graph merely because they contain successful HTML bytes.
      const allowGlobal = page.pathname !== '/404' && page.pathname !== '/500';
      const semanticSite = {
        siteUrl: env.siteUrl,
        base: env.base,
        trailingSlash: env.trailingSlash,
        ...(env.i18n ? { i18n: env.i18n } : {}),
      };
      const breadcrumbTrail = catalogBreadcrumbTrail(page.pathname, catalogPages, semanticSite);
      const initial = {
        html: page.representations.html ?? '',
        page: publicPage,
        site: semanticSite,
        allowGlobal,
        breadcrumbTrail,
        graph: null,
        explicit: false,
      };
      const baselineInput = {
        html: initial.html,
        page: publicPage,
        config,
        site: semanticSite,
        allowGlobal,
        breadcrumbTrail,
      };
      const { internalBaseline, authoredBaseline } = await cachedStage(
        processingCache,
        'graph-baseline-v1',
        { ...initial, schema: config.schema, configSite: config.site, metadata: config.metadata },
        () => ({
          internalBaseline: enrichHtmlHead(baselineInput),
          authoredBaseline: enrichHtmlHead({ ...baselineInput, inspectAuthored: true }),
        }),
        (value) =>
          Boolean(
            value &&
              typeof value === 'object' &&
              /** @type {any} */ (value).internalBaseline?.page?.id === page.id &&
              Array.isArray(/** @type {any} */ (value).authoredBaseline?.diagnostics),
          ),
        (outcome) => ctx.observe(page.pathname, 'graph-baseline', outcome),
      );
      const baseline = {
        ...internalBaseline,
        authoredGraph: authoredBaseline.authoredGraph,
      };
      const semantic = await ctx.runStage('graph:build', initial, {
        pathname: page.pathname,
        mode: 'build',
        validate: (value) =>
          isGraphEnvelope(value, {
            id: page.id,
            pathname: page.pathname,
            site: semanticSite,
          }),
      });
      const semanticDiagnostics = uniqueDiagnostics([
        ...semantic.diagnostics,
        ...authoredBaseline.diagnostics,
      ]);
      ctx.diagnostics.push(...semanticDiagnostics);
      if (semantic.isolated) {
        pages[index] = { ...page, diagnostics: [...page.diagnostics, ...semanticDiagnostics] };
        if (page.htmlPath)
          writer.stageTransform(page.htmlPath, 'head-marker-redaction', stripAeoHeadMarkers);
        continue;
      }
      const reconciled = reconcileSemanticEnvelope({
        baseline,
        value: /** @type {any} */ (semantic.value),
        siteUrl: siteScopeUrl(env.siteUrl, env.base),
        strictReferences: config.schema.strictReferences,
        pathname: page.pathname,
      });
      if (!reconciled.valid) {
        ctx.diagnostics.push(...reconciled.diagnostics);
        pages[index] = {
          ...page,
          diagnostics: [...page.diagnostics, ...semanticDiagnostics, ...reconciled.diagnostics],
        };
        if (page.htmlPath)
          writer.stageTransform(page.htmlPath, 'head-marker-redaction', stripAeoHeadMarkers);
        continue;
      }
      const value = reconciled.value;
      ctx.diagnostics.push(...reconciled.diagnostics);
      const candidate = isPageRecord(value.page) ? value.page : page;
      const enrichedHtml =
        typeof value.html === 'string' ? value.html : stripAeoHeadMarkers(initial.html);
      const enrichedPage = {
        ...candidate,
        representations: { ...candidate.representations, html: enrichedHtml },
        diagnostics: [...candidate.diagnostics, ...semanticDiagnostics, ...reconciled.diagnostics],
      };
      const corpusGraph = value.normalizedGraph?.entries ? value.normalizedGraph : value.graph;
      if (corpusGraph?.entries) {
        enrichedPage.entities = corpusGraph.entries.map((/** @type {any} */ entry) => entry.entity);
        semanticPages.push({ page: enrichedPage, graph: corpusGraph });
      }
      pages[index] = /** @type {typeof page} */ ({ ...page, ...enrichedPage });
      if (page.htmlPath) {
        writer.stageTransform(
          page.htmlPath,
          'semantic-head',
          createSemanticHeadTransform(ctx, {
            page,
            publicPage,
            semanticSite,
            allowGlobal,
            breadcrumbTrail,
            baseline,
            enrichedHtml,
            reconciled,
            value,
            corpusGraph,
          }),
        );
      }
    }
  }
  return semanticPages;
}

/**
 * The `semantic-head` transform of one page. Every per-page value it reads is
 * passed in: none of them is reassigned after the page's semantic stage ran.
 * @param {BuildContext} ctx
 * @param {{
 *   page: import('./pages.js').BuildPages[number];
 *   publicPage: import('../../index.js').AeoPageRecord;
 *   semanticSite: { siteUrl: string; base: string; trailingSlash: 'always'|'never'|'ignore'; i18n?: import('../../shared/locale.js').LocaleSnapshot };
 *   allowGlobal: boolean;
 *   breadcrumbTrail: ReadonlyArray<{ name: string; item: string }> | null;
 *   baseline: ReturnType<typeof enrichHtmlHead>;
 *   enrichedHtml: string;
 *   reconciled: ReconciledEnvelope;
 *   value: ReconciledEnvelope['value'];
 *   corpusGraph: import('../../schema.js').AeoGraph | null;
 * }} captured
 * @returns {(html: string) => string}
 */
function createSemanticHeadTransform(ctx, captured) {
  const { config, env } = ctx;
  const {
    page,
    publicPage,
    semanticSite,
    allowGlobal,
    breadcrumbTrail,
    baseline,
    enrichedHtml,
    reconciled,
    value,
    corpusGraph,
  } = captured;
  /** @param {import('../../schema.js').AeoGraph | null | undefined} refreshedGraph */
  const assertStaticCorpusStable = (refreshedGraph) => {
    if (
      !config.schema.corpus.enabled ||
      env.runtimeCorpora ||
      sameSemanticEntities(
        refreshedGraph?.entries ? refreshedGraph : null,
        corpusGraph?.entries ? corpusGraph : null,
      )
    )
      return;
    if (
      !ctx.diagnostics.some(
        (diagnostic) =>
          diagnostic.code === 'schema-corpus-late-semantic-change' &&
          diagnostic.pathname === page.pathname,
      )
    ) {
      ctx.diagnostics.push({
        version: 1,
        code: 'schema-corpus-late-semantic-change',
        severity: 'error',
        message:
          'A page semantic graph changed after the static schema corpus was collected; the artifact transaction was aborted.',
        pathname: page.pathname,
      });
    }
    throw new SemanticTransformConflictError();
  };
  return (html) => {
    const refreshedInternal = enrichHtmlHead({
      html,
      page: publicPage,
      config,
      site: semanticSite,
      allowGlobal,
      breadcrumbTrail,
    });
    if (!env.pluginDispatcher?.hasUserHooks('graph:build')) {
      assertStaticCorpusStable(refreshedInternal.normalizedGraph ?? refreshedInternal.graph);
      return refreshedInternal.html;
    }

    const refreshedAuthored = enrichHtmlHead({
      html,
      page: publicPage,
      config,
      site: semanticSite,
      allowGlobal,
      inspectAuthored: true,
      breadcrumbTrail,
    });
    const refreshedBaseline = {
      ...refreshedInternal,
      authoredGraph: refreshedAuthored.authoredGraph,
    };

    // User graph hooks already ran once at the public lifecycle boundary.
    // Reapply only their non-managed HTML delta, then regenerate managed
    // JSON-LD against the latest authored graph and HTML bytes.
    try {
      const pluginHtml = applyHtmlDelta(
        removeManagedGraph(refreshedInternal.html),
        removeManagedGraph(baseline.html),
        removeManagedGraph(enrichedHtml),
      );
      const replayed = applySemanticGraphPatch(
        refreshedInternal.graph,
        reconciled.changes.managedPatch,
      );
      if (!replayed.valid) {
        if (
          !ctx.diagnostics.some(
            (diagnostic) =>
              diagnostic.code === 'plugin-graph-inconsistent' &&
              diagnostic.pathname === page.pathname,
          )
        ) {
          ctx.diagnostics.push({
            version: 1,
            code: 'plugin-graph-inconsistent',
            severity: 'error',
            message:
              'A graph plugin change conflicted with semantic facts added later in the build.',
            pathname: page.pathname,
          });
        }
        throw new SemanticTransformConflictError();
      }
      const finalized = reconcileSemanticEnvelope({
        baseline: refreshedBaseline,
        value: {
          ...value,
          html: pluginHtml,
          graph: replayed.graph,
          normalizedGraph: refreshedInternal.normalizedGraph,
        },
        siteUrl: siteScopeUrl(env.siteUrl, env.base),
        strictReferences: config.schema.strictReferences,
        pathname: page.pathname,
      });
      if (!finalized.valid) {
        for (const diagnostic of finalized.diagnostics) {
          if (
            !ctx.diagnostics.some(
              (current) =>
                current.code === diagnostic.code && current.pathname === diagnostic.pathname,
            )
          ) {
            ctx.diagnostics.push(diagnostic);
          }
        }
        throw new SemanticTransformConflictError();
      }
      const refreshedCorpusGraph = finalized.value.normalizedGraph?.entries
        ? finalized.value.normalizedGraph
        : finalized.value.graph;
      assertStaticCorpusStable(refreshedCorpusGraph);
      return finalized.value.html;
    } catch (error) {
      if (
        error instanceof HtmlDeltaConflictError &&
        !ctx.diagnostics.some(
          (diagnostic) =>
            diagnostic.code === 'plugin-html-delta-conflict' &&
            diagnostic.pathname === page.pathname,
        )
      ) {
        ctx.diagnostics.push({
          version: 1,
          code: 'plugin-html-delta-conflict',
          severity: 'error',
          message:
            'A plugin HTML replacement could not be reapplied safely after the page changed; the artifact transaction was aborted.',
          pathname: page.pathname,
        });
      }
      throw error;
    }
  };
}

/**
 * Reapply one already-validated plugin replacement as its smallest contiguous
 * delta. Internal head enrichment is rerun against current bytes first, so the
 * ordinary path remains fully targeted and byte-stable.
 * @param {string} current
 * @param {string} before
 * @param {string} after
 */
export function applyHtmlDelta(current, before, after) {
  if (before === after) return current;
  let prefix = 0;
  const prefixLimit = Math.min(before.length, after.length);
  while (prefix < prefixLimit && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;

  let suffix = 0;
  const suffixLimit = Math.min(before.length - prefix, after.length - prefix);
  while (
    suffix < suffixLimit &&
    before.charCodeAt(before.length - suffix - 1) === after.charCodeAt(after.length - suffix - 1)
  )
    suffix++;

  const removed = before.slice(prefix, before.length - suffix);
  const inserted = after.slice(prefix, after.length - suffix);
  if (!removed) {
    const right = before.slice(prefix, prefix + 80);
    if (!right) return `${current}${inserted}`;
    const at = current.indexOf(right);
    if (at === -1 || current.indexOf(right, at + right.length) !== -1) {
      throw new HtmlDeltaConflictError();
    }
    return `${current.slice(0, at)}${inserted}${current.slice(at)}`;
  }
  const first = current.indexOf(removed);
  if (first === -1 || current.indexOf(removed, first + removed.length) !== -1) {
    throw new HtmlDeltaConflictError();
  }
  return `${current.slice(0, first)}${inserted}${current.slice(first + removed.length)}`;
}

export class HtmlDeltaConflictError extends Error {
  constructor() {
    super(
      'astro-aeo: a plugin HTML replacement could not be reapplied safely after the page changed.',
    );
    this.name = 'HtmlDeltaConflictError';
  }
}

export class SemanticTransformConflictError extends Error {
  constructor() {
    super(
      'astro-aeo: a plugin semantic replacement could not be reconciled safely after the page changed.',
    );
    this.name = 'SemanticTransformConflictError';
  }
}
