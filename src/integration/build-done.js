// @ts-check
import { stagePrivateRag } from '../corpus/rag/build/rag-store.js';
import { validateRagReplacement } from '../corpus/rag/rag-records.js';
import { cachedStage, runCachedPluginStage } from '../cache/stage-cache.js';
import { stageBuildEvidence } from '../cache/evidence.js';
import { PLUGIN_PAGE_LOSS_CODES } from '../plugins/build/dispatcher.js';
import { createDistHtmlSource } from '../page/build/dist-html.js';
import { stripSourceMarkers } from './strip-markers.js';
import { resolveSiteMeta } from '../config/config.js';
import { emitDotMd } from '../markdown/build/dotmd.js';
import { stageCorpusArtifacts } from '../corpus/build/emit-corpus.js';
import { emitDomainProfile } from '../discovery/build/emit-domain-profile.js';
import { emitUrlMap } from '../discovery/build/url-map.js';
import { writeDiagnosticsManifest } from '../cache/diagnostics.js';
import { describeProcessingCacheReset, openProcessingCache } from '../cache/processing-cache.js';
import {
  indexNowLockReleaseDiagnostic,
  readIndexNowPrivateState,
} from '../discovery/indexnow/build/indexnow.js';
import { stageIndexNowBuild } from './build-stages/indexnow.js';
import { renderSchemaCorpus, validateCollectedSchemaGraphs } from '../semantic/schema-corpus.js';
import { siteScopeUrl, stableCanonical } from '../shared/html/canonical.js';
import { enrichHtmlHead, stripAeoHeadMarkers } from '../semantic/head.js';
import { catalogBreadcrumbTrail } from '../semantic/catalog-breadcrumbs.js';
import { EDGE_MANIFEST_ROUTE, serializeEdgeManifest } from '../edge/build/edge-manifest.js';
import {
  applySemanticGraphPatch,
  reconcileSemanticEnvelope,
  removeManagedGraph,
  sameSemanticEntities,
} from '../semantic/semantic-envelope.js';
import { isGraphEnvelope, isPageRecord } from '../plugins/plugin-validation.js';
import { uniqueDiagnostics } from '../shared/diagnostics.js';
import {
  HtmlDeltaConflictError,
  SemanticTransformConflictError,
  applyHtmlDelta,
} from './build-stages/semantic.js';
import { emitPluginArtifacts, runBuildComplete } from './build-stages/plugin-artifacts.js';
import { createBuildContext } from './build-stages/context.js';
import { loadBuildCatalogPages } from './build-stages/catalogs.js';
import {
  collectAndRunPageStages,
  discoverPageDescriptors,
  localizeAndVersionPages,
} from './build-stages/pages.js';
import { createBuildWriter } from './build-stages/writer.js';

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
  const ctx = createBuildContext({
    config,
    env,
    dir,
    logger,
    diagnostics: buildDiagnostics,
    processingCache,
  });

  const { loadedCatalogs, catalogPages } = await loadBuildCatalogPages(ctx);

  const { pageDescriptors, markerDescriptors } = await discoverPageDescriptors(ctx, rawPages, catalogPages);
  let pages = await collectAndRunPageStages(ctx, pageDescriptors);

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

  const writer = createBuildWriter(ctx, {
    getPages: () => pages,
    writeManifest,
    onSettled: releaseLocks,
    staleDeletion: !processingReadOnly,
  });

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
        (outcome) => ctx.observe(page.pathname, 'graph-baseline', outcome),
      );
      const baseline = {
        ...internalBaseline,
        authoredGraph: authoredBaseline.authoredGraph,
      };
      const semantic = await ctx.runStage('graph:build', initial, {
        pathname: page.pathname,
        mode: 'build',
        validate: (value) => isGraphEnvelope(value, {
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
        ctx.diagnostics.push(...reconciled.diagnostics);
        pages[index] = {
          ...page,
          diagnostics: [...page.diagnostics, ...semanticDiagnostics, ...reconciled.diagnostics],
        };
        if (page.htmlPath) writer.stageTransform(page.htmlPath, 'head-marker-redaction', stripAeoHeadMarkers);
        continue;
      }
      const value = reconciled.value;
      ctx.diagnostics.push(...reconciled.diagnostics);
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
          if (!ctx.diagnostics.some((diagnostic) =>
            diagnostic.code === 'schema-corpus-late-semantic-change' &&
            diagnostic.pathname === page.pathname)) {
            ctx.diagnostics.push({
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
              if (!ctx.diagnostics.some((diagnostic) =>
                diagnostic.code === 'plugin-graph-inconsistent' &&
                diagnostic.pathname === page.pathname)) {
                ctx.diagnostics.push({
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
                if (!ctx.diagnostics.some((current) =>
                  current.code === diagnostic.code && current.pathname === diagnostic.pathname)) {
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
            if (error instanceof HtmlDeltaConflictError && !ctx.diagnostics.some(
              (diagnostic) =>
                diagnostic.code === 'plugin-html-delta-conflict' &&
                diagnostic.pathname === page.pathname,
            )) {
              ctx.diagnostics.push({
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

  pages = localizeAndVersionPages(ctx, pages);

  if (!config.schema.corpus.enabled && semanticPages.length > 0) {
    const stableSite = stableCanonical(env.siteUrl);
    if (stableSite) {
      ctx.diagnostics.push(...validateCollectedSchemaGraphs(semanticPages, {
        siteUrl: siteScopeUrl(stableSite, env.base) ?? stableSite,
        strictReferences: config.schema.strictReferences,
      }));
    }
  }

  if (config.schema.corpus.enabled && !env.runtimeCorpora) {
    const stableSite = stableCanonical(env.siteUrl);
    if (!stableSite) {
      ctx.diagnostics.push({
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
        ctx.diagnostics.push(...corpus.diagnostics);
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
          ctx.diagnostics.push(...findings.map((finding) => ({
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
          ctx.diagnostics.push({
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
      ctx.diagnostics,
      Boolean(env.runtimeCorpora),
    );
  }

  const written = emitDotMd(pages, config, writer, {
    siteUrl: env.siteUrl,
    diagnostics: ctx.diagnostics,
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
        undefined, (outcome) => ctx.trace.push({ pathname: record.metadata.pathname, stage: 'rag:record', outcome })).then((result) => {
          ctx.trace.push({ pathname: record.metadata.pathname, stage: 'rag:record',
            outcome: result.isolated ? 'isolated' : result.dropped ? 'dropped' :
              JSON.stringify(record.metadata) === JSON.stringify(result.value.metadata) ? 'kept' : 'replaced' });
          return result;
        });
    } : undefined,
    tokenizer: env.corpusTokenizer,
    i18n: env.i18n,
    diagnostics: ctx.diagnostics,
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
    !ctx.diagnostics.some((diagnostic) => incompleteInventoryCodes.has(diagnostic.code));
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
      diagnostics: ctx.diagnostics,
    });
  }

  if (env.pluginDispatcher) {
    await runBuildComplete(env.pluginDispatcher, pages, ctx.diagnostics);
  }

  // Evidence only: pages rendered on demand are outside the build's reach, so a
  // snapshot must not claim their absence. Stale deletion keeps its own flag.
  const evidence = stageBuildEvidence({
    projectRoot: env.projectRoot, pages, semanticPages, writer,
    inventoryComplete: inventoryComplete && !env.onDemandPages, trace: ctx.trace, diagnostics: ctx.diagnostics, ragRecords: corpus.ragRecords,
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
