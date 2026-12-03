// @ts-check
import { stagePrivateRag } from '../corpus/rag/build/rag-store.js';
import { validateRagReplacement } from '../corpus/rag/rag-records.js';
import { normalizeVersionPages } from '../corpus/versions/version-pages.js';
import { cachedStage, runCachedPluginStage } from '../cache/stage-cache.js';
import { stageBuildEvidence } from '../cache/evidence.js';
import { collectPages } from '../page/build/collect.js';
import { createArtifactWriter } from '../output/build/artifacts.js';
import { PLUGIN_PAGE_LOSS_CODES } from '../plugins/build/dispatcher.js';
import { createDistHtmlSource } from '../page/build/dist-html.js';
import { stripSourceMarkers } from '../build/strip-markers.js';
import {
  importCatalogModule,
  loadCatalogPages,
  mergeCatalogPages,
  resolveCatalogSpecifier,
} from '../page/build/catalogs.js';
import { resolveSiteMeta } from '../config/config.js';
import { emitDotMd } from '../markdown/build/dotmd.js';
import { stageCorpusArtifacts } from '../corpus/build/emit-corpus.js';
import { emitDomainProfile } from '../discovery/build/emit-domain-profile.js';
import { emitUrlMap } from '../discovery/build/url-map.js';
import {
  diagnosticsManifestPath,
  serializeDiagnosticsManifest,
  writeDiagnosticsManifest,
} from '../cache/diagnostics.js';
import { describeProcessingCacheReset, openProcessingCache } from '../cache/processing-cache.js';
import {
  INDEXNOW_PUBLIC_PATH,
  collectIndexNowFingerprints,
  eligibleIndexNowOrigins,
  ensureIndexNowPrivateDirectory,
  indexNowLockReleaseDiagnostic,
  indexNowStatePathname,
  normalizeIndexNowOrigin,
  readIndexNowPrivateState,
} from '../discovery/indexnow/build/indexnow.js';
import {
  prepareIndexNowQueue,
  serializeIndexNowAcknowledgment,
  serializeIndexNowPrepareInput,
  serializeIndexNowQueue,
  serializeIndexNowStateManifest,
} from '../discovery/indexnow/build/indexnow-state.js';
import { createLocaleSnapshot, normalizeOrigin, normalizePageAlternates, resolvePageLocale } from '../shared/locale.js';
import { isOwnedArtifactPath } from '../serving/owned-artifacts.js';
import { renderSchemaCorpus, validateCollectedSchemaGraphs } from '../semantic/schema-corpus.js';
import { siteScopeUrl, stableCanonical } from '../shared/html/canonical.js';
import { enrichHtmlHead, stripAeoHeadMarkers } from '../semantic/head.js';
import { catalogBreadcrumbTrail } from '../semantic/catalog-breadcrumbs.js';
import { recommendedAuditDiagnostics } from '../audit/build.js';
import { deploymentFactsPath, serializeDeploymentFacts } from '../cache/deployment-facts.js';
import { EDGE_MANIFEST_ROUTE, serializeEdgeManifest } from '../edge/build/edge-manifest.js';
import { routePatternFor } from '../page/route-facts.js';
import {
  applySemanticGraphPatch,
  reconcileSemanticEnvelope,
  removeManagedGraph,
  sameSemanticEntities,
} from '../semantic/semantic-envelope.js';
import {
  isExtractionEnvelope,
  isGraphEnvelope,
  isPageDescriptor,
  isPageMetadata,
  isPageRecord,
} from '../plugins/plugin-validation.js';

/**
 * @typedef {object} BuildEnv
 * @property {string} siteUrl
 * @property {string} base
 * @property {'always'|'never'|'ignore'} trailingSlash
 * @property {'directory'|'file'} buildFormat
 * @property {string} projectRoot
 * @property {Map<string, string>} routeEntrypoints
 * @property {{ pattern: RegExp; routePattern: string }[]} [routePatterns]
 * @property {Set<string>} [resolvedRoutePaths]  Concrete route pathnames, for collision checks.
 * @property {{ pattern: RegExp; prerendered: boolean }[]} [resolvedRouteMatchers]
 *   Dynamic project routes, for collision checks.
 * @property {URL} [publicDir]                   Astro's publicDir, for collision checks.
 * @property {import('../index.js').Diagnostic[]} [diagnostics]
 * @property {boolean} [runtimeCorpora]            A page renders on demand, so middleware owns the corpus paths.
 * @property {boolean} [onDemandPages]             A project page renders on demand, outside the build inventory.
 * @property {{ module: string; specifier: string; namespace: any }[]} [catalogModules]
 * @property {import('../renderers/markdown-renderers.js').MarkdownRendererEntry[]} [markdownRenderers]
 * @property {Awaited<ReturnType<typeof import('../plugins/build/dispatcher.js').createPluginDispatcher>>} [pluginDispatcher]
 * @property {'cloudflare'|'netlify'|'vercel'|null} [edgeProvider] Static edge negotiation provider, when configured.
 * @property {string | null} [adapterName]
 * @property {boolean} [serverOutput]
 * @property {import('../shared/locale.js').LocaleSnapshot} [i18n]
 * @property {import('../index.js').CorpusTokenizerModule} [corpusTokenizer]
 */

/**
 * Orchestrate all build-time outputs.
 *
 * @param {import('../index.js').ResolvedAstroAeoConfig} config
 * @param {{ dir: URL; pages: { pathname: string }[]; logger: { info: (m: string) => void; warn: (m: string) => void } }} options
 * @param {BuildEnv} env
 */
export async function onBuildDone(config, options, env) {
  const { dir, pages: rawPages, logger } = options;
  const buildDiagnostics = env.diagnostics ?? (env.diagnostics = []);
  const buildStarted = Date.now();
  const processingCache = openProcessingCache(env.projectRoot, {
    enabled: config.cache?.enabled !== false,
    diagnostics: buildDiagnostics,
    logger,
  });
  const indexNowPrivate = config.discovery.indexNow.enabled
    ? readIndexNowPrivateState(env.projectRoot, {
      onLockReleaseError: (error) => {
        const diagnostic = indexNowLockReleaseDiagnostic(error);
        buildDiagnostics.push(diagnostic);
        logger.warn(`astro-aeo: ${diagnostic.message}`);
      },
    })
    : undefined;
  if (indexNowPrivate) buildDiagnostics.push(...indexNowPrivate.diagnostics);

  /** Pages the last diagnostics manifest of this build described; null until one is written. */
  /** @type {import('../page/page-model.js').BuildPage[] | null} */
  let manifestPages = null;
  /** @param {import('../page/page-model.js').BuildPage[]} pages */
  const writeManifest = (pages) => {
    writeDiagnosticsManifest(env.projectRoot, pages, buildDiagnostics);
    manifestPages = pages;
  };

  let locksReleased = false;
  const releaseLocks = () => {
    if (locksReleased) return;
    locksReleased = true;
    const reported = buildDiagnostics.length;
    processingCache.close();
    indexNowPrivate?.close();
    // Release runs after the artifact transaction committed the manifest, so a
    // lock-release failure would otherwise reach only the logger.
    if (manifestPages && buildDiagnostics.length > reported) {
      try {
        writeDiagnosticsManifest(env.projectRoot, manifestPages, buildDiagnostics);
      } catch (error) {
        logger.warn(
          'astro-aeo: the diagnostics manifest could not record the lock-release failure ' +
            `(${/** @type {any} */ (error)?.code ?? 'unknown error'}).`,
        );
      }
    }
  };

  try {
    return await onBuildDoneLocked(config, options, env, {
      rawPages,
      logger,
      dir,
      buildDiagnostics,
      buildStarted,
      processingCache,
      indexNowPrivate,
      releaseLocks,
      writeManifest,
    });
  } catch (error) {
    // Writer onSettled only runs after commit. Release immediately when setup or
    // staging throws so locks cannot leak across builds.
    releaseLocks();
    throw error;
  }
}

/**
 * @param {import('../index.js').ResolvedAstroAeoConfig} config
 * @param {{ dir: URL; pages: { pathname: string }[]; logger: { info: (m: string) => void; warn: (m: string) => void } }} options
 * @param {BuildEnv} env
 * @param {{
 *   rawPages: { pathname: string }[];
 *   logger: { info: (m: string) => void; warn: (m: string) => void };
 *   dir: URL;
 *   buildDiagnostics: import('../index.js').Diagnostic[];
 *   buildStarted: number;
 *   processingCache: ReturnType<typeof openProcessingCache>;
 *   indexNowPrivate: ReturnType<typeof readIndexNowPrivateState> | undefined;
 *   releaseLocks: () => void;
 *   writeManifest: (pages: import('../page/page-model.js').BuildPage[]) => void;
 * }} session
 */
async function onBuildDoneLocked(config, options, env, session) {
  const {
    rawPages,
    logger,
    dir,
    buildDiagnostics,
    buildStarted,
    processingCache,
    indexNowPrivate,
    releaseLocks,
    writeManifest,
  } = session;

  // Astro includes concrete prerendered `getStaticPaths()` results in this build
  // page list. Catalogs add request-time or external inventory and may enrich a
  // matching concrete descriptor with exact source and metadata.
  const catalogModules = env.catalogModules;
  const buildCatalogs = catalogModules
    ? catalogModules.map(({ module }) => ({ module }))
    : config.pages.catalogs;
  const loadedCatalogs = buildCatalogs.length
    ? await loadCatalogPages(
        buildCatalogs,
        (/** @type {string} */ module) => {
          const preloaded = catalogModules?.find((candidate) => candidate.module === module);
          return preloaded
            ? Promise.resolve(preloaded.namespace)
            : importCatalogModule(resolveCatalogSpecifier(module, env.projectRoot));
        },
        logger,
        {
          command: 'build',
          siteUrl: env.siteUrl,
          base: env.base,
          trailingSlash: env.trailingSlash,
        },
        env.diagnostics ?? [],
      )
    : { pages: [], inventoryComplete: true };
  const loadedCatalogPages = loadedCatalogs.pages;
  // A descriptor may name any host Astro is configured for, but only those. An
  // unconfigured origin would otherwise reach the corpus planner and invent a
  // locale family for a host this project does not publish.
  const configuredOrigins = new Set([
    ...(env.i18n?.origins ?? []),
    // An origin named only for IndexNow is still one this project publishes. Dropping
    // its pages here while keeping its acknowledgments would read as a mass removal.
    ...config.discovery.indexNow.origins.map((item) => item.origin),
    ...(normalizeOrigin(env.siteUrl) ? [/** @type {string} */ (normalizeOrigin(env.siteUrl))] : []),
  ]);
  const catalogPages = loadedCatalogPages.filter((page) => {
    if (isOwnedArtifactPath(page.pathname, config)) {
      env.diagnostics?.push({
        version: 1,
        code: 'catalog-owned-artifact-excluded',
        severity: 'warning',
        message: `Catalog page ${page.pathname} was excluded because Astro-AEO owns that artifact path.`,
        pathname: page.pathname,
        ...(page.sourcePath ? { sourcePath: page.sourcePath } : {}),
      });
      return false;
    }
    const origin = page.origin === undefined ? null : normalizeOrigin(page.origin);
    if (origin && !configuredOrigins.has(origin)) {
      env.diagnostics?.push({
        version: 1,
        code: 'catalog-unconfigured-origin',
        severity: 'warning',
        message: `Catalog page ${page.pathname} names an origin this project is not configured for and was excluded.`,
        pathname: page.pathname,
        ...(page.sourcePath ? { sourcePath: page.sourcePath } : {}),
      });
      return false;
    }
    return true;
  });
  if (catalogPages.length) {
    logger.info(`astro-aeo: ${catalogPages.length} page(s) contributed by catalogs`);
  }

  /** @type {Array<{ pathname: string; stage: string; outcome: string }>} */
  const processingTrace = [];
  /** @param {string} pathname @param {string} stage @param {string} outcome */
  const observe = (pathname, stage, outcome) => processingTrace.push({ pathname, stage, outcome });
  /** @template T @param {import('../index.js').AstroAeoPluginStage} stage @param {T} initial
   * @param {{ pathname?: string; mode?: 'build'|'runtime'; validate?: (value: unknown) => boolean }} context */
  const runStage = async (stage, initial, context) => {
    const result = await runCachedPluginStage(
      /** @type {NonNullable<BuildEnv['pluginDispatcher']>} */ (env.pluginDispatcher),
      processingCache, stage, initial, context,
      stage === 'graph:build' ? { schema: config.schema, site: config.site, metadata: config.metadata } : undefined,
      (outcome) => observe(context.pathname ?? '/', stage, outcome),
    );
    observe(context.pathname ?? '/', `${stage}:action`, result.isolated ? 'isolated'
      : result.dropped ? 'dropped' : JSON.stringify(result.value) === JSON.stringify(initial) ? 'kept' : 'replaced');
    return result;
  };

  let pageDescriptors = mergeCatalogPages(rawPages.map((page) => ({ ...page,
    routePattern: routePatternFor(page.pathname, env.routePatterns) ??
      routePatternFor(`${env.base.replace(/\/$/, '')}/${page.pathname.replace(/^\//, '')}`, env.routePatterns),
  })), catalogPages);
  // Marker removal covers every concrete page Astro reported, including a page
  // a discovered hook later isolates before collection. The marker payload is
  // private transport and must never depend on lifecycle eligibility.
  const markerDescriptors = [...pageDescriptors];
  if (env.pluginDispatcher) {
    const discovered = [];
    for (const descriptor of pageDescriptors) {
      const result = await runStage('page:discovered', descriptor, {
        pathname: descriptor.pathname,
        mode: 'build',
        validate: (value) => isPageDescriptor(value) && value.pathname === descriptor.pathname,
      });
      env.diagnostics?.push(...result.diagnostics);
      if (!result.isolated) discovered.push(result.value);
    }
    pageDescriptors = discovered;
  }
  let pages = await collectPages(pageDescriptors, config, {
    distDir: dir,
    siteUrl: env.siteUrl,
    base: env.base,
    trailingSlash: env.trailingSlash,
    buildFormat: env.buildFormat,
    projectRoot: env.projectRoot,
    routeEntrypoints: env.routeEntrypoints,
    logger,
    diagnostics: buildDiagnostics,
    renderers: env.markdownRenderers,
    cache: processingCache,
    observe,
  });

  if (config.corpus.versions) {
    const initialVersions = normalizeVersionPages(pages.map((page) => {
      const localized = resolvePageLocale(page, env.i18n ?? createLocaleSnapshot(undefined, env.siteUrl), {
        unresolvedLanguage: config.i18n.unresolvedLanguage, siteDefaultLocale: config.site.defaultLocale,
      }).page;
      return localized;
    }), config.corpus.versions, { base: env.base, i18n: env.i18n });
    buildDiagnostics.push(...initialVersions.diagnostics);
    pages = initialVersions.pages;
  }

  if (env.pluginDispatcher) {
    const processed = [];
    for (const original of pages) {
      const extracted = await runStage('page:extract', {
        representations: original.representations,
        extraction: original.extraction ?? null,
        source: original.source,
      }, {
        pathname: original.pathname,
        mode: 'build',
        validate: isExtractionEnvelope,
      });
      env.diagnostics?.push(...extracted.diagnostics);
      if (extracted.isolated) continue;
      let page = {
        ...original,
        ...('representations' in extracted.value ? { representations: extracted.value.representations } : {}),
        ...('extraction' in extracted.value ? { extraction: extracted.value.extraction ?? undefined } : {}),
        ...('source' in extracted.value ? { source: extracted.value.source ?? undefined } : {}),
      };
      page.markdown = page.representations.markdown ?? '';
      const { htmlPath: _htmlPath, mdPath: _mdPath, _generatedVersionAlternates: _generated, ...publicPage } = /** @type {typeof page & { _generatedVersionAlternates?: unknown }} */ (page);
      const transformed = await runStage('page:transform', publicPage, {
        pathname: page.pathname,
        mode: 'build',
        validate: (value) => isPageRecord(value) && value.id === page.id && value.pathname === page.pathname,
      });
      env.diagnostics?.push(...transformed.diagnostics);
      if (transformed.isolated) continue;
      page = {
        ...original,
        ...transformed.value,
        markdown: transformed.value.representations.markdown ?? '',
      };
      const metadata = await runStage('page:metadata', page.metadata, {
        pathname: page.pathname,
        mode: 'build',
        validate: isPageMetadata,
      });
      env.diagnostics?.push(...metadata.diagnostics);
      if (metadata.isolated) continue;
      processed.push({ ...page, metadata: metadata.value, title: metadata.value.title, description: metadata.value.description ?? '' });
    }
    pages = processed;
  }

  const home = pages.find((p) => p.pathname === '/');
  const { name: siteName, description: siteDescription } = resolveSiteMeta(
    config,
    env.siteUrl,
    home?.title ?? '',
  );

  // A disabled cache opted out of reuse, not out of private-state writes; only
  // an enabled cache that failed to open (locked or invalid) is read-only, and
  // then this build has no stale deletion authority and IndexNow state waits.
  const processingReadOnly = processingCache.enabled && processingCache.readOnly;

  // One writer for the whole build, so it can see every claim and report a
  // collision between two generators, a project route, or a public/ file.
  const writer = createArtifactWriter({
    distDir: dir,
    logger,
    routePaths: env.resolvedRoutePaths,
    routeMatchers: env.resolvedRouteMatchers,
    publicDir: env.publicDir,
    deferred: true,
    projectRoot: env.projectRoot,
    base: env.base,
    replacePaths: config.artifacts?.replace ?? [],
    diagnostics: env.diagnostics ?? [],
    failOn: config.validation?.failOn ?? 'error',
    validationOnBuild: config.validation?.onBuild ?? 'artifacts',
    // Pulled only under `validation.onBuild: 'recommended'`, after every page is final.
    diagnosticsProvider: () => [
      ...pages.flatMap((page) => page.diagnostics),
      ...recommendedAuditDiagnostics(pages),
    ],
    onDiagnostics: () => writeManifest(pages),
    onSettled: releaseLocks,
    staleDeletion: !processingReadOnly,
  });
  if (env.projectRoot) {
    /** @type {any} */ (writer).stagePrivateWrite?.(
      deploymentFactsPath(env.projectRoot),
      () => serializeDeploymentFacts({
        output: env.serverOutput ? 'server' : 'static',
        adapter: env.adapterName ?? null,
        base: env.base,
        buildFormat: env.buildFormat,
        trailingSlash: env.trailingSlash,
        negotiation: config.markdown.enabled ? config.markdown.negotiation : 'off',
        edgeProvider: env.edgeProvider ?? null,
        ownership: /** @type {any} */ (writer).ledgerArtifacts?.() ??
          /** @type {any} */ (writer).resolve?.().manifestEntries ?? [],
      }),
      { mode: 0o600, confineTo: env.projectRoot },
    );
  }
  /** @type {any} */ (writer).stagePrivateWrite?.(
    diagnosticsManifestPath(env.projectRoot),
    () => serializeDiagnosticsManifest(pages, env.diagnostics ?? []),
    { mode: 0o600, confineTo: env.projectRoot },
  );

  /** @type {{ page: import('../index.js').AeoPageRecord; graph: import('../schema.js').AeoGraph }[]} */
  const semanticPages = [];
  if (env.pluginDispatcher) {
    for (let index = 0; index < pages.length; index++) {
      const page = pages[index];
      const { htmlPath: _htmlPath, mdPath: _mdPath, _generatedVersionAlternates: _generated, ...publicPage } = /** @type {typeof page & { _generatedVersionAlternates?: unknown }} */ (page);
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
      const breadcrumbTrail = catalogBreadcrumbTrail(
        page.pathname,
        catalogPages,
        semanticSite,
      );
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
      const { internalBaseline, authoredBaseline } = await cachedStage(processingCache,
        'graph-baseline-v1', { ...initial, schema: config.schema, configSite: config.site, metadata: config.metadata },
        () => ({
          internalBaseline: enrichHtmlHead(baselineInput),
          authoredBaseline: enrichHtmlHead({ ...baselineInput, inspectAuthored: true }),
        }),
        (value) => Boolean(value && typeof value === 'object' &&
          /** @type {any} */ (value).internalBaseline?.page?.id === page.id &&
          Array.isArray(/** @type {any} */ (value).authoredBaseline?.diagnostics)),
        (outcome) => observe(page.pathname, 'graph-baseline', outcome),
      );
      const baseline = {
        ...internalBaseline,
        authoredGraph: authoredBaseline.authoredGraph,
      };
      const semantic = await runStage('graph:build', initial, {
        pathname: page.pathname,
        mode: 'build',
        validate: (value) => isGraphEnvelope(value, {
          id: page.id,
          pathname: page.pathname,
          site: semanticSite,
        }),
      });
      const semanticDiagnostics = uniqueBuildDiagnostics([
        ...semantic.diagnostics,
        ...authoredBaseline.diagnostics,
      ]);
      env.diagnostics?.push(...semanticDiagnostics);
      if (semantic.isolated) {
        pages[index] = { ...page, diagnostics: [...page.diagnostics, ...semanticDiagnostics] };
        if (page.htmlPath) writer.stageTransform(page.htmlPath, 'head-marker-redaction', stripAeoHeadMarkers);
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
        buildDiagnostics.push(...reconciled.diagnostics);
        pages[index] = {
          ...page,
          diagnostics: [...page.diagnostics, ...semanticDiagnostics, ...reconciled.diagnostics],
        };
        if (page.htmlPath) writer.stageTransform(page.htmlPath, 'head-marker-redaction', stripAeoHeadMarkers);
        continue;
      }
      const value = reconciled.value;
      buildDiagnostics.push(...reconciled.diagnostics);
      const candidate = isPageRecord(value.page) ? value.page : page;
      const enrichedHtml = typeof value.html === 'string' ? value.html : stripAeoHeadMarkers(initial.html);
      const enrichedPage = {
        ...candidate,
        representations: { ...candidate.representations, html: enrichedHtml },
        diagnostics: [
          ...candidate.diagnostics,
          ...semanticDiagnostics,
          ...reconciled.diagnostics,
        ],
      };
      const corpusGraph = value.normalizedGraph?.entries ? value.normalizedGraph : value.graph;
      if (corpusGraph?.entries) {
        enrichedPage.entities = corpusGraph.entries.map((/** @type {any} */ entry) => entry.entity);
        semanticPages.push({ page: enrichedPage, graph: corpusGraph });
      }
      pages[index] = /** @type {typeof page} */ ({ ...page, ...enrichedPage });
      if (page.htmlPath) {
        /** @param {import('../schema.js').AeoGraph | null | undefined} refreshedGraph */
        const assertStaticCorpusStable = (refreshedGraph) => {
          if (
            !config.schema.corpus.enabled ||
            env.runtimeCorpora ||
            sameSemanticEntities(
              refreshedGraph?.entries ? refreshedGraph : null,
              corpusGraph?.entries ? corpusGraph : null,
            )
          ) return;
          if (!buildDiagnostics.some((diagnostic) =>
            diagnostic.code === 'schema-corpus-late-semantic-change' &&
            diagnostic.pathname === page.pathname)) {
            buildDiagnostics.push({
              version: 1,
              code: 'schema-corpus-late-semantic-change',
              severity: 'error',
              message: 'A page semantic graph changed after the static schema corpus was collected; the artifact transaction was aborted.',
              pathname: page.pathname,
            });
          }
          throw new SemanticTransformConflictError();
        };
        writer.stageTransform(page.htmlPath, 'semantic-head', (html) => {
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
              if (!buildDiagnostics.some((diagnostic) =>
                diagnostic.code === 'plugin-graph-inconsistent' &&
                diagnostic.pathname === page.pathname)) {
                buildDiagnostics.push({
                  version: 1,
                  code: 'plugin-graph-inconsistent',
                  severity: 'error',
                  message: 'A graph plugin change conflicted with semantic facts added later in the build.',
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
                if (!buildDiagnostics.some((current) =>
                  current.code === diagnostic.code && current.pathname === diagnostic.pathname)) {
                  buildDiagnostics.push(diagnostic);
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
            if (error instanceof HtmlDeltaConflictError && !buildDiagnostics.some(
              (diagnostic) =>
                diagnostic.code === 'plugin-html-delta-conflict' &&
                diagnostic.pathname === page.pathname,
            )) {
              buildDiagnostics.push({
                version: 1,
                code: 'plugin-html-delta-conflict',
                severity: 'error',
                message: 'A plugin HTML replacement could not be reapplied safely after the page changed; the artifact transaction was aborted.',
                pathname: page.pathname,
              });
            }
            throw error;
          }
        });
      }
    }
  }

  let localizedPages = pages.map((page) => {
    const result = resolvePageLocale(page, env.i18n ?? {
      locales: [],
      origins: env.siteUrl ? [env.siteUrl] : [],
      ...(env.siteUrl ? { primaryOrigin: env.siteUrl } : {}),
      prefixDefaultLocale: false,
      manual: false,
    }, {
      unresolvedLanguage: config.i18n?.unresolvedLanguage ?? 'default',
      siteDefaultLocale: config.site.defaultLocale,
    });
    buildDiagnostics.push(...result.diagnostics);
    return result.excluded ? { ...result.page, corpusExcluded: true } : result.page;
  });
  // Preserve the ordinary pre-i18n project shape when one rendered language
  // is present and catalog pages carry no language declaration. The sole
  // observed language is the deterministic project default for this build.
  if ((env.i18n?.locales.length ?? 0) === 0) {
    const concrete = [...new Set(localizedPages.flatMap((page) =>
      !page.corpusExcluded && page.language && page.locale ? [page.language] : [],
    ))];
    if (concrete.length === 1) {
      localizedPages = localizedPages.map((page) => page.corpusExcluded || page.locale != null
        ? page
        : { ...page, locale: concrete[0], language: concrete[0] });
    }
  }
  const alternates = normalizePageAlternates(localizedPages);
  buildDiagnostics.push(...alternates.diagnostics);
  const versioned = normalizeVersionPages(alternates.pages, config.corpus.versions, { base: env.base, i18n: env.i18n });
  buildDiagnostics.push(...versioned.diagnostics);
  pages = versioned.pages;
  if (
    (config.i18n?.indexes === 'locale' || config.i18n?.indexes === 'both') &&
    pages.some((page) => !page.corpusExcluded && page.locale == null)
  ) {
    buildDiagnostics.push({
      version: 1,
      code: 'corpus-locale-required',
      severity: 'error',
      message: `i18n.indexes "${config.i18n.indexes}" requires every corpus page to resolve to a concrete locale.`,
    });
    pages = pages.map((page) => page.locale == null ? { ...page, corpusExcluded: true } : page);
  }

  if (!config.schema.corpus.enabled && semanticPages.length > 0) {
    const stableSite = stableCanonical(env.siteUrl);
    if (stableSite) {
      env.diagnostics?.push(...validateCollectedSchemaGraphs(semanticPages, {
        siteUrl: siteScopeUrl(stableSite, env.base) ?? stableSite,
        strictReferences: config.schema.strictReferences,
      }));
    }
  }

  if (config.schema.corpus.enabled && !env.runtimeCorpora) {
    const stableSite = stableCanonical(env.siteUrl);
    if (!stableSite) {
      env.diagnostics?.push({
        version: 1,
        code: 'schema-corpus-canonical-missing',
        severity: 'error',
        message: 'The schema corpus requires a configured stable Astro site URL.',
      });
    } else {
      try {
        const graphPath = `${env.base || ''}${config.schema.corpus.graphPath}`;
        const scopeUrl = siteScopeUrl(stableSite, env.base) ?? stableSite;
        const corpus = renderSchemaCorpus(semanticPages, {
          graphUrl: new URL(graphPath, stableSite).href,
          siteUrl: scopeUrl,
          strictReferences: config.schema.strictReferences,
        });
        env.diagnostics?.push(...corpus.diagnostics);
        writer.write({
          route: config.schema.corpus.graphPath,
          owner: { kind: 'core', name: 'schemaGraph' },
          representation: corpus.graph,
          group: 'astro-aeo/schema-corpus',
        });
        writer.write({
          route: config.schema.corpus.mapPath,
          owner: { kind: 'core', name: 'schemaMap' },
          representation: corpus.map,
          group: 'astro-aeo/schema-corpus',
        });
      } catch (error) {
        const findings = /** @type {any} */ (error)?.result?.findings;
        if (Array.isArray(findings) && findings.length > 0) {
          env.diagnostics?.push(...findings.map((finding) => ({
            version: /** @type {const} */ (1),
            code: typeof finding.code === 'string' ? finding.code : 'schema-corpus-invalid',
            severity: finding.severity === 'warning' || finding.severity === 'info'
              ? finding.severity
              : /** @type {const} */ ('error'),
            message: typeof finding.message === 'string'
              ? finding.message
              : 'The semantic corpus pair failed cross-page validation and was omitted.',
          })));
        } else {
          env.diagnostics?.push({
            version: 1,
            code: 'schema-corpus-invalid',
            severity: 'error',
            message: 'The semantic corpus pair failed cross-page validation and was omitted.',
          });
        }
      }
    }
  } else if (config.schema.corpus.enabled) {
    writer.write({
      route: config.schema.corpus.graphPath,
      owner: { kind: 'core', name: 'schemaGraph' },
      runtime: true,
      group: 'astro-aeo/schema-corpus',
    });
    writer.write({
      route: config.schema.corpus.mapPath,
      owner: { kind: 'core', name: 'schemaMap' },
      runtime: true,
      group: 'astro-aeo/schema-corpus',
    });
  }

  if (env.pluginDispatcher) {
    await emitPluginArtifacts(
      env.pluginDispatcher,
      pages,
      writer,
      env.diagnostics ?? [],
      Boolean(env.runtimeCorpora),
    );
  }

  const written = emitDotMd(pages, config, writer, {
    siteUrl: env.siteUrl,
    diagnostics: buildDiagnostics,
    cache: processingCache,
  });
  if (config.markdown.enabled) logger.info(`astro-aeo: emitted ${written} .md companion files`);

  if (env.edgeProvider && config.markdown.enabled && config.markdown.negotiation !== 'off') {
    const mode = config.markdown.negotiation;
    const provider = env.edgeProvider;
    writer.write({
      owner: 'edgeManifest',
      route: EDGE_MANIFEST_ROUTE,
      representation: { body: '', contentType: 'application/json; charset=utf-8' },
      onConflict: 'overwrite',
      // The body lists only companions that survived ownership arbitration.
      produce: (emitted) => serializeEdgeManifest({ pages, provider, mode, base: env.base, emitted, cacheControl: config.markdown.cacheControl }),
    });
  }

  const corpus = await stageCorpusArtifacts(pages, config, {
    siteUrl: env.siteUrl,
    base: env.base,
    siteMeta: { name: siteName, description: siteDescription },
    writer,
    runtime: Boolean(env.runtimeCorpora),
    ragHook: env.pluginDispatcher ? (record) => {
      const context = { pathname: record.metadata.pathname, validate: (/** @type {unknown} */ value) => validateRagReplacement(value, record) };
      return runCachedPluginStage(/** @type {NonNullable<typeof env.pluginDispatcher>} */ (env.pluginDispatcher), processingCache, 'rag:record', record, context,
        undefined, (outcome) => processingTrace.push({ pathname: record.metadata.pathname, stage: 'rag:record', outcome })).then((result) => {
          processingTrace.push({ pathname: record.metadata.pathname, stage: 'rag:record',
            outcome: result.isolated ? 'isolated' : result.dropped ? 'dropped' :
              JSON.stringify(record.metadata) === JSON.stringify(result.value.metadata) ? 'kept' : 'replaced' });
          return result;
        });
    } : undefined,
    tokenizer: env.corpusTokenizer,
    i18n: env.i18n,
    diagnostics: buildDiagnostics,
    cache: processingCache,
  });
  if (corpus.artifacts.length > 0) {
    logger.info(
      env.runtimeCorpora
        ? 'astro-aeo: request-time middleware owns the configured corpus paths'
        : `astro-aeo: planned ${corpus.artifacts.length} corpus artifact(s)`,
    );
  }

  emitDomainProfile(dir, config, env.siteUrl, writer);
  if (config.site.profile.enabled) logger.info('astro-aeo: emitted /.well-known/domain-profile.json');

  // Unconditional, and last, so it also covers pages every generator skipped.
  const stripped = stripSourceMarkers(
    markerDescriptors,
    createDistHtmlSource({ distDir: dir, buildFormat: env.buildFormat }),
    writer,
  );
  if (stripped) logger.info(`astro-aeo: removed the source marker from ${stripped} page(s)`);

  // The URL map lives under the project root rather than dist, but remains an
  // owned artifact and must participate in cross-generator collision checks.
  if (config.corpus.urlMap.enabled) {
    const urlMapWritten = emitUrlMap(pages, config, env.projectRoot, new Date(), writer);
    if (urlMapWritten) {
      logger.info(`astro-aeo: emitted ${config.corpus.urlMap.outputFilepath}`);
    }
  }

  // Computed here, not next to the catalog load, because most page drops happen after
  // that point: the descriptor filter above, a plugin that failed rather than isolating
  // on purpose, and an unreadable built HTML file. `env.diagnostics` is one array for the
  // whole hook, so every one of those pushes is visible by now.
  const incompleteInventoryCodes = new Set([
    // Catalog preflight and load.
    'catalog-load-failed',
    'catalog-missing-list-pages',
    'catalog-unsupported-module-format',
    // Descriptors this build refused after the catalog produced them.
    'catalog-owned-artifact-excluded',
    'catalog-unconfigured-origin',
    // A page whose built HTML could not be read. Still live, just unseen.
    'page-html-unreadable',
    // A plugin failed. An explicit `plugin-scope-isolated` is a deliberate choice and
    // is excluded, as are the page-model skip reasons, which are user intent.
    ...PLUGIN_PAGE_LOSS_CODES,
  ]);
  const inventoryComplete = loadedCatalogs.inventoryComplete &&
    !buildDiagnostics.some((diagnostic) => incompleteInventoryCodes.has(diagnostic.code));
  if (!inventoryComplete) /** @type {any} */ (writer).withholdStaleDeletion?.();

  if (config.discovery.indexNow.enabled && indexNowPrivate) {
    stageIndexNowBuild({
      config,
      env,
      pages,
      semanticPages,
      writer,
      privateState: indexNowPrivate,
      processingReadOnly,
      inventoryComplete,
      diagnostics: buildDiagnostics,
    });
  }

  if (env.pluginDispatcher) {
    await runBuildComplete(env.pluginDispatcher, pages, env.diagnostics ?? []);
  }

  // Evidence only: pages rendered on demand are outside the build's reach, so a
  // snapshot must not claim their absence. Stale deletion keeps its own flag.
  const evidence = stageBuildEvidence({
    projectRoot: env.projectRoot, pages, semanticPages, writer,
    inventoryComplete: inventoryComplete && !env.onDemandPages, trace: processingTrace, diagnostics: buildDiagnostics, ragRecords: corpus.ragRecords,
    cacheReasons: processingCache.stats.invalidations,
  });

  // An incomplete inventory did not see every page, so keep the entries it
  // could not touch instead of sweeping them and extracting them again later.
  if (config.corpus.rag.enabled && corpus.ragRecords) stagePrivateRag({
    projectRoot: env.projectRoot, writer, records: corpus.ragRecords,
    buildDigest: () => evidence().buildDigest, inventoryComplete,
    buildTimeIncomplete: Boolean(env.runtimeCorpora),
  });
  processingCache.stage(/** @type {any} */ (writer), { sweep: inventoryComplete });
  // Keep diagnostics observable for integrations and test harnesses that call
  // only the primary build hook. The late finalizer writes the same sanitized
  // payload again inside the artifact transaction for normal Astro builds.
  writeManifest(pages);
  if (processingCache.stats.reset) logger.info(describeProcessingCacheReset(processingCache.stats.reset));
  logger.info(
    `astro-aeo: processing cache ${processingCache.stats.hits} hit(s), ` +
      `${processingCache.stats.misses} miss(es), ${Date.now() - buildStarted}ms collection time`,
  );

  return writer;
}

/**
 * Stage IndexNow public and private state without resolving a secret or sending
 * a request. Every byte joins the same deferred transaction as build artifacts.
 * @param {{
 *   config: import('../index.js').ResolvedAstroAeoConfig;
 *   env: BuildEnv;
 *   pages: import('../page/page-model.js').AeoPageRecord[];
 *   semanticPages: { page: import('../index.js').AeoPageRecord; graph: import('../schema.js').AeoGraph }[];
 *   writer: ReturnType<typeof createArtifactWriter>;
 *   privateState: ReturnType<typeof readIndexNowPrivateState>;
 *   processingReadOnly: boolean;
 *   inventoryComplete: boolean;
 *   diagnostics: import('../index.js').Diagnostic[];
 * }} options
 */
function stageIndexNowBuild(options) {
  const { config, env, writer, privateState, processingReadOnly, inventoryComplete, diagnostics } = options;
  let primaryOrigin;
  try { primaryOrigin = normalizeIndexNowOrigin(env.siteUrl); }
  catch {
    diagnostics.push({
      version: 1,
      code: 'indexnow-site-required',
      severity: 'error',
      message: 'IndexNow requires Astro site to be a public HTTPS origin.',
    });
    return;
  }

  // An incomplete inventory withholds removals inside the diff itself, so additions
  // still reach the queue. read-only is now reserved for state this build cannot write
  // at all: a locked or invalid private ledger, or a read-only processing cache.
  const stateUnavailable = processingReadOnly || privateState.readOnly;
  const readOnly = stateUnavailable;
  /** @type {import('../discovery/indexnow/build/indexnow-state.js').IndexNowAcknowledgmentV1} */
  const priorAck = stateUnavailable ? { version: 1, origins: [] } : privateState.acknowledgment;
  /** @type {import('../discovery/indexnow/build/indexnow-state.js').IndexNowQueueV1} */
  const priorQueue = stateUnavailable ? { version: 1, origins: [] } : privateState.queue;
  const stateMode = config.discovery.indexNow.state;
  const configuredOrigins = eligibleIndexNowOrigins({
    primaryOrigin,
    i18nOrigins: env.i18n?.origins ?? [],
    overrides: config.discovery.indexNow.origins,
    mode: stateMode,
  });
  const eligiblePages = stateMode === 'public'
    ? options.pages.filter((page) => {
        try { return new URL(page.canonicalUrl ?? page.url).origin === primaryOrigin; }
        catch { return true; }
      })
    : options.pages;
  const semanticGraphs = new Map(options.semanticPages.map((entry) => [
    `${entry.page.origin ?? primaryOrigin}\u0000${entry.page.id}`,
    entry.graph,
  ]));
  const acknowledged = priorAck.origins
    .filter((item) => configuredOrigins.has(item.origin))
    .flatMap((item) => item.acknowledged);
  const fingerprints = collectIndexNowFingerprints(eligiblePages, {
    acknowledged,
    origins: configuredOrigins,
    graphFor(page) {
      return semanticGraphs.get(`${page.origin ?? primaryOrigin}\u0000${page.id}`) ?? null;
    },
  });
  diagnostics.push(...fingerprints.diagnostics);

  const originOverrides = config.discovery.indexNow.origins
    .filter((item) => stateMode !== 'public' || item.origin === primaryOrigin)
    .map((item) => ({ ...item }));
  if (!originOverrides.some((item) => item.origin === primaryOrigin)) {
    originOverrides.push({ origin: primaryOrigin });
  }
  const input = {
    version: /** @type {const} */ (1),
    projectRoot: env.projectRoot,
    mode: stateMode,
    submit: config.discovery.indexNow.submit,
    strict: config.discovery.indexNow.strict,
    base: env.base,
    statePathname: indexNowStatePathname(env.base),
    key: config.discovery.indexNow.key,
    ...(config.discovery.indexNow.keyLocation
      ? { keyLocation: config.discovery.indexNow.keyLocation }
      : {}),
    origins: originOverrides,
    // Every origin this build may notify, including Astro i18n domains that
    // carry no explicit override. The CLI scopes retained cache state against
    // this set; scoping against `origins` alone drops secondary-domain URLs.
    eligibleOrigins: [...configuredOrigins].sort(),
    current: fingerprints.current,
    inventoryComplete,
  };
  const prepared = prepareIndexNowQueue(input, {
    acknowledgment: {
      version: 1,
      origins: priorAck.origins.filter((item) => configuredOrigins.has(item.origin)),
    },
    priorQueue: {
      version: 1,
      origins: priorQueue.origins.filter((item) => configuredOrigins.has(item.origin)),
    },
  });
  for (const warning of prepared.warnings) diagnostics.push({
    version: 1,
    code: 'indexnow-state-mode-adjusted',
    severity: 'warning',
    message: warning,
  });

  if (!inventoryComplete) {
    diagnostics.push({
      version: 1,
      code: 'indexnow-inventory-incomplete',
      severity: 'warning',
      message: 'This build could not see every page, so IndexNow withheld removals. New and changed pages were queued normally.',
    });
  }

  // A read-only build must not publish a state manifest either. Its digest would
  // advance while the pending queue kept the previous target, and `indexnow submit`
  // rejects that mismatch for the whole origin.
  if (readOnly) {
    diagnostics.push({
      version: 1,
      code: 'indexnow-state-read-only',
      severity: 'warning',
      message: 'IndexNow state was not advanced because reusable build state is locked or invalid.',
    });
    return;
  }

  let publicAccepted = true;
  if (stateMode === 'public') {
    const manifest = prepared.manifests.find((item) => item.origin === primaryOrigin);
    if (!manifest) {
      diagnostics.push({
        version: 1,
        code: 'indexnow-state-unavailable',
        severity: 'error',
        message: 'IndexNow could not create a host-local public state manifest.',
      });
      return;
    }
    writer.write({
      route: INDEXNOW_PUBLIC_PATH,
      owner: { kind: 'core', name: 'indexNowState' },
      representation: {
        body: serializeIndexNowStateManifest(manifest),
        contentType: 'application/json; charset=utf-8',
      },
    });
    const deployedPath = indexNowStatePathname(env.base);
    const preview = /** @type {any} */ (writer).preview?.();
    publicAccepted = Boolean(preview?.manifestEntries?.some((/** @type {any} */ entry) =>
      entry.pathname === deployedPath && entry.status === 'emitted'
    ));
    if (!publicAccepted) {
      diagnostics.push({
        version: 1,
        code: 'indexnow-state-unavailable',
        severity: 'error',
        message: 'The public IndexNow state path is owned by the project or another artifact; notification state was not advanced.',
        pathname: deployedPath,
      });
    }
  }

  if (!publicAccepted) return;

  try { ensureIndexNowPrivateDirectory(env.projectRoot); }
  catch {
    diagnostics.push({
      version: 1,
      code: 'indexnow-state-unavailable',
      severity: 'error',
      message: 'The private IndexNow state directory could not be prepared safely.',
    });
    return;
  }
  const targets = new Map(prepared.manifests.map((item) => [item.origin, item.digest]));
  const stagedInput = {
    ...input,
    origins: input.origins.map((item) => ({
      ...item,
      ...(targets.get(item.origin) ? { targetDigest: targets.get(item.origin) } : {}),
    })),
  };
  const deferred = /** @type {any} */ (writer);
  deferred.stagePrivateWrite(
    privateState.paths.prepareInput,
    serializeIndexNowPrepareInput(stagedInput),
    { mode: 0o600, confineTo: env.projectRoot },
  );
  deferred.stagePrivateWrite(
    privateState.paths.pending,
    serializeIndexNowQueue(prepared.queue),
    { mode: 0o600, confineTo: env.projectRoot },
  );
  deferred.stagePrivateWrite(
    privateState.paths.acknowledgment,
    serializeIndexNowAcknowledgment(prepared.acknowledgment),
    { mode: 0o600, confineTo: env.projectRoot },
  );
}

/**
 * Reapply one already-validated plugin replacement as its smallest contiguous
 * delta. Internal head enrichment is rerun against current bytes first, so the
 * ordinary path remains fully targeted and byte-stable.
 * @param {string} current
 * @param {string} before
 * @param {string} after
 */
function applyHtmlDelta(current, before, after) {
  if (before === after) return current;
  let prefix = 0;
  const prefixLimit = Math.min(before.length, after.length);
  while (prefix < prefixLimit && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;

  let suffix = 0;
  const suffixLimit = Math.min(before.length - prefix, after.length - prefix);
  while (
    suffix < suffixLimit &&
    before.charCodeAt(before.length - suffix - 1) === after.charCodeAt(after.length - suffix - 1)
  ) suffix++;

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

class HtmlDeltaConflictError extends Error {
  constructor() {
    super('astro-aeo: a plugin HTML replacement could not be reapplied safely after the page changed.');
    this.name = 'HtmlDeltaConflictError';
  }
}

class SemanticTransformConflictError extends Error {
  constructor() {
    super('astro-aeo: a plugin semantic replacement could not be reconciled safely after the page changed.');
    this.name = 'SemanticTransformConflictError';
  }
}

/** @param {import('../index.js').Diagnostic[]} diagnostics */
function uniqueBuildDiagnostics(diagnostics) {
  const seen = new Set();
  return diagnostics.filter((diagnostic) => {
    const key = JSON.stringify([
      diagnostic.version,
      diagnostic.code,
      diagnostic.severity,
      diagnostic.message,
      diagnostic.pathname ?? null,
      diagnostic.sourcePath ?? null,
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {unknown} value @param {{ id: string; pathname: string; replace?: boolean }} expected */
function isArtifactEnvelope(value, expected) {
  const candidate = /** @type {any} */ (value);
  return Boolean(
    candidate &&
    typeof candidate === 'object' &&
    candidate.claim?.id === expected.id &&
    candidate.claim?.pathname === expected.pathname &&
    candidate.claim?.replace === expected.replace &&
    candidate.representation &&
    typeof candidate.representation.body === 'string' &&
    typeof candidate.representation.contentType === 'string'
  );
}

/**
 * @param {Awaited<ReturnType<typeof import('../plugins/build/dispatcher.js').createPluginDispatcher>>} dispatcher
 * @param {import('../index.js').AeoPageRecord[]} pages
 * @param {ReturnType<typeof createArtifactWriter>} writer
 * @param {import('../index.js').Diagnostic[]} diagnostics
 * @param {boolean} runtimeOutput
 */
async function emitPluginArtifacts(dispatcher, pages, writer, diagnostics, runtimeOutput) {
  const safePages = pages.map((page) => ({ id: page.id, pathname: page.pathname }));
  for (const claim of dispatcher.claims) {
    const generated = await dispatcher.run('artifact:generate', {
      claim: { id: claim.id, pathname: claim.pathname, ...(claim.replace ? { replace: true } : {}) },
      pages: safePages,
      representation: null,
    }, {
      mode: 'build',
      pathname: claim.pathname,
      validate: (value) => isArtifactEnvelope(value, claim),
    });
    diagnostics.push(...generated.diagnostics);
    if (generated.isolated) continue;
    const representation = /** @type {any} */ (generated.value).representation;
    if (!representation || typeof representation.body !== 'string' || typeof representation.contentType !== 'string') {
      diagnostics.push({
        version: 1,
        code: 'plugin-artifact-missing',
        severity: 'error',
        message: `Plugin "${claim.plugin}" did not produce a valid representation for its declared artifact.`,
        pathname: claim.pathname,
      });
      continue;
    }
    const validated = await dispatcher.run('artifact:validate', {
      claim: {
        id: claim.id,
        pathname: claim.pathname,
        ...(claim.replace ? { replace: true } : {}),
      },
      representation,
    }, {
      mode: 'build',
      pathname: claim.pathname,
      validate: (value) => isArtifactEnvelope(value, claim),
    });
    diagnostics.push(...validated.diagnostics);
    if (validated.isolated) continue;
    const validatedRepresentation = /** @type {any} */ (validated.value).representation;
    const runtimeClaim = runtimeOutput && dispatcher.runtimeManifest.plugins.some((plugin) =>
      plugin.name === claim.plugin && plugin.claims.some((candidate) =>
        candidate.id === claim.id && candidate.pathname === claim.pathname,
      ),
    );
    writer.write({
      route: claim.pathname,
      owner: { kind: 'plugin', name: claim.plugin, claimId: claim.id },
      replace: claim.replace,
      representation: validatedRepresentation,
      ...(runtimeClaim ? { runtime: true } : {}),
    });
  }
}

/**
 * Run the final public lifecycle stage after every ordinary artifact candidate
 * and HTML transform has been staged, but before the ownership writer applies
 * the validation threshold and commits any enrichment.
 * @param {Awaited<ReturnType<typeof import('../plugins/build/dispatcher.js').createPluginDispatcher>>} dispatcher
 * @param {import('../index.js').AeoPageRecord[]} pages
 * @param {import('../index.js').Diagnostic[]} diagnostics
 */
async function runBuildComplete(dispatcher, pages, diagnostics) {
  const summary = await dispatcher.run('build:complete', {
    pages: pages.length,
    artifactPaths: dispatcher.claims.map((claim) => claim.pathname).sort(),
    diagnostics: {
      error: diagnostics.filter((item) => item.severity === 'error').length,
      warning: diagnostics.filter((item) => item.severity === 'warning').length,
      info: diagnostics.filter((item) => item.severity === 'info').length,
    },
  }, { mode: 'build' });
  diagnostics.push(...summary.diagnostics);
  if (summary.isolated) {
    diagnostics.push({
      version: 1,
      code: 'plugin-build-complete-isolated',
      severity: 'error',
      message: 'A plugin isolated the pending build during build:complete.',
    });
  }
}
