// @ts-check
import { stagePrivateRag } from '../../content/corpus/rag/build/rag-store.js';
import { validateRagReplacement } from '../../content/corpus/rag/rag-records.js';
import { runCachedPluginStage } from '../../base/cache/stage-cache.js';
import { stageBuildEvidence } from '../../base/cache/evidence.js';
import { PLUGIN_PAGE_LOSS_CODES } from '../../request/plugins/build/dispatcher.js';
import { createDistHtmlSource } from '../../content/page/build/dist-html.js';
import { stripSourceMarkers } from './strip-markers.js';
import { guardUncommittedBuild } from './uncommitted-builds.js';
import { resolveSiteMeta } from '../config/config.js';
import { emitDotMd } from '../../content/markdown/build/dotmd.js';
import { stageCorpusArtifacts } from '../../content/corpus/build/emit-corpus.js';
import { emitDomainProfile } from '../../discovery/build/emit-domain-profile.js';
import { emitUrlMap } from '../../discovery/build/url-map.js';
import { writeDiagnosticsManifest } from '../../base/cache/diagnostics.js';
import { describeProcessingCacheReset, openProcessingCache } from '../../base/cache/processing-cache.js';
import { indexNowLockReleaseDiagnostic, readIndexNowPrivateState } from '../../discovery/indexnow/build/indexnow.js';
import { stageIndexNowBuild } from './build-stages/indexnow.js';
import { EDGE_MANIFEST_ROUTE, serializeEdgeManifest } from '../../request/edge/build/edge-manifest.js';
import { emitPluginArtifacts, runBuildComplete } from './build-stages/plugin-artifacts.js';
import { createBuildContext } from './build-stages/context.js';
import { loadBuildCatalogPages } from './build-stages/catalogs.js';
import { collectAndRunPageStages, discoverPageDescriptors, localizeAndVersionPages } from './build-stages/pages.js';
import { createBuildWriter } from './build-stages/writer.js';
import { stageSemanticGraphs } from './build-stages/semantic.js';
import { stageSchemaCorpus } from './build-stages/schema-corpus.js';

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
 * @property {import('../../entries/index.js').Diagnostic[]} [diagnostics]
 * @property {boolean} [runtimeCorpora]            A page renders on demand, so middleware owns the corpus paths.
 * @property {boolean} [onDemandPages]             A project page renders on demand, outside the build inventory.
 * @property {{ module: string; specifier: string; namespace: any }[]} [catalogModules]
 * @property {import('../../content/renderers/markdown-renderers.js').MarkdownRendererEntry[]} [markdownRenderers]
 * @property {Awaited<ReturnType<typeof import('../../request/plugins/build/dispatcher.js').createPluginDispatcher>>} [pluginDispatcher]
 * @property {'cloudflare'|'netlify'|'vercel'|null} [edgeProvider] Static edge negotiation provider, when configured.
 * @property {string | null} [adapterName]
 * @property {boolean} [serverOutput]
 * @property {import('../../base/shared/locale.js').LocaleSnapshot} [i18n]
 * @property {import('../../entries/index.js').CorpusTokenizerModule} [corpusTokenizer]
 * @property {boolean} [guardExit]
 *   Abort the writer when the process exits before it commits. Only the build hook sets it,
 *   so a direct caller (a test) never adds a process listener.
 */

/**
 * Orchestrate all build-time outputs.
 *
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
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
  /** @type {import('../../content/page/page-model.js').BuildPage[] | null} */
  let manifestPages = null;
  /** How many diagnostics the last diagnostics manifest of this build recorded. */
  let manifestCount = 0;
  /** @param {import('../../content/page/page-model.js').BuildPage[]} pages */
  const writeManifest = (pages) => {
    writeDiagnosticsManifest(env.projectRoot, pages, buildDiagnostics);
    manifestPages = pages;
    manifestCount = buildDiagnostics.length;
  };

  /** The pages whose markers the build strips; null until page discovery has run. */
  /** @type {{ pathname: string }[] | null} */
  let markerPages = null;

  /** Disarms this build's exit guard; a no-op until the guard is armed. */
  let disarmExitGuard = () => {};
  /** @param {ReturnType<typeof import('../../base/output/build/artifacts.js').createArtifactWriter>} writer */
  const armExitGuard = (writer) => {
    if (env.guardExit !== true) return;
    // A later integration can throw before the sitemap finalizer commits this
    // writer, and then Astro exits: abort it there, so the staged redactions
    // still run and the writer settles, which releases the locks.
    disarmExitGuard = guardUncommittedBuild(() => {
      try {
        writer.abort(new Error('astro-aeo: the build ended before its artifacts were committed.'));
      } catch {
        // abort always rethrows; the process is already exiting with its own status.
      }
    });
  };

  let locksReleased = false;
  const releaseLocks = () => {
    // A settled writer (committed, failed, or aborted) has nothing left to abort.
    disarmExitGuard();
    if (locksReleased) return;
    locksReleased = true;
    processingCache.close();
    indexNowPrivate?.close();
    // Release runs after the last manifest write, so a diagnostic added since then
    // (a lock-release failure, or a marker redaction failure while a validation
    // failure aborts the commit) would otherwise reach only the logger.
    if (manifestPages && buildDiagnostics.length > manifestCount) {
      try {
        writeManifest(manifestPages);
      } catch (error) {
        logger.warn(`astro-aeo: the diagnostics manifest could not record diagnostics added after it was written (${/** @type {any} */ (error)?.code ?? 'unknown error'}).`);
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
      recordMarkerPages: (pages) => {
        markerPages = pages;
      },
      armExitGuard,
    });
  } catch (error) {
    // The writer of a failed hook is never returned, so its staged marker
    // redactions never commit: strip the markers straight to disk instead (this
    // never throws, so the original error is the one that propagates). Writer
    // onSettled only runs after commit, so release the locks here as well, or
    // they would leak across builds.
    stripMarkersAfterFailure(markerPages ?? rawPages, { distDir: dir, buildFormat: env.buildFormat }, buildDiagnostics, logger);
    releaseLocks();
    throw error;
  }
}

/**
 * Best-effort marker removal for a build hook that failed before its writer
 * committed. Page by page, so one unwritable page does not keep the markers in
 * every other one, and never throws.
 * @param {{ pathname: string }[]} pages
 * @param {Parameters<typeof createDistHtmlSource>[0]} output
 * @param {import('../../entries/index.js').Diagnostic[]} diagnostics
 * @param {{ warn: (m: string) => void }} logger
 */
function stripMarkersAfterFailure(pages, output, diagnostics, logger) {
  let source;
  try {
    source = createDistHtmlSource(output);
  } catch {
    return;
  }
  let failures = 0;
  for (const page of pages) {
    try {
      stripSourceMarkers([page], source);
    } catch {
      failures++;
    }
  }
  if (!failures) return;
  const message = `astro-aeo: the build failed and Astro-AEO could not remove the source marker from ${failures} page(s).`;
  try {
    diagnostics.push({ version: 1, code: 'artifact-redaction-failed', severity: 'error', message });
    logger.warn(message);
  } catch {
    // Reporting is best effort too: the build error is what Astro shows.
  }
}

/**
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @param {{ dir: URL; pages: { pathname: string }[]; logger: { info: (m: string) => void; warn: (m: string) => void } }} options
 * @param {BuildEnv} env
 * @param {{
 *   rawPages: { pathname: string }[];
 *   logger: { info: (m: string) => void; warn: (m: string) => void };
 *   dir: URL;
 *   buildDiagnostics: import('../../entries/index.js').Diagnostic[];
 *   buildStarted: number;
 *   processingCache: ReturnType<typeof openProcessingCache>;
 *   indexNowPrivate: ReturnType<typeof readIndexNowPrivateState> | undefined;
 *   releaseLocks: () => void;
 *   writeManifest: (pages: import('../../content/page/page-model.js').BuildPage[]) => void;
 *   recordMarkerPages: (pages: { pathname: string }[]) => void;
 *   armExitGuard: (writer: ReturnType<typeof import('../../base/output/build/artifacts.js').createArtifactWriter>) => void;
 * }} session
 */
async function onBuildDoneLocked(config, options, env, session) {
  const { rawPages, logger, dir, buildDiagnostics, buildStarted, processingCache, indexNowPrivate, releaseLocks, writeManifest, recordMarkerPages, armExitGuard } = session;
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
  recordMarkerPages(markerDescriptors);
  let pages = await collectAndRunPageStages(ctx, pageDescriptors);

  const home = pages.find((p) => p.pathname === '/');
  const { name: siteName, description: siteDescription } = resolveSiteMeta(config, env.siteUrl, home?.title ?? '');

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
  armExitGuard(writer);

  const semanticPages = await stageSemanticGraphs(ctx, pages, catalogPages, writer);

  pages = localizeAndVersionPages(ctx, pages);

  stageSchemaCorpus(ctx, semanticPages, writer);

  if (env.pluginDispatcher) {
    await emitPluginArtifacts(env.pluginDispatcher, pages, writer, ctx.diagnostics, Boolean(env.runtimeCorpora));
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
    ragHook: env.pluginDispatcher
      ? (record) => {
          const context = { pathname: record.metadata.pathname, validate: (/** @type {unknown} */ value) => validateRagReplacement(value, record) };
          return runCachedPluginStage(/** @type {NonNullable<typeof env.pluginDispatcher>} */ (env.pluginDispatcher), processingCache, 'rag:record', record, context, undefined, (outcome) => ctx.trace.push({ pathname: record.metadata.pathname, stage: 'rag:record', outcome })).then((result) => {
            ctx.trace.push({ pathname: record.metadata.pathname, stage: 'rag:record', outcome: result.isolated ? 'isolated' : result.dropped ? 'dropped' : JSON.stringify(record.metadata) === JSON.stringify(result.value.metadata) ? 'kept' : 'replaced' });
            return result;
          });
        }
      : undefined,
    tokenizer: env.corpusTokenizer,
    i18n: env.i18n,
    diagnostics: ctx.diagnostics,
    cache: processingCache,
  });
  if (corpus.artifacts.length > 0) {
    logger.info(env.runtimeCorpora ? 'astro-aeo: request-time middleware owns the configured corpus paths' : `astro-aeo: planned ${corpus.artifacts.length} corpus artifact(s)`);
  }

  emitDomainProfile(dir, config, env.siteUrl, writer);
  if (config.site.profile.enabled) logger.info('astro-aeo: emitted /.well-known/domain-profile.json');

  // Unconditional, and last, so it also covers pages every generator skipped.
  const stripped = stripSourceMarkers(markerDescriptors, createDistHtmlSource({ distDir: dir, buildFormat: env.buildFormat }), writer);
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
  const inventoryComplete = loadedCatalogs.inventoryComplete && !ctx.diagnostics.some((diagnostic) => incompleteInventoryCodes.has(diagnostic.code));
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
    projectRoot: env.projectRoot,
    pages,
    semanticPages,
    writer,
    inventoryComplete: inventoryComplete && !env.onDemandPages,
    trace: ctx.trace,
    diagnostics: ctx.diagnostics,
    ragRecords: corpus.ragRecords,
    cacheReasons: processingCache.stats.invalidations,
  });

  // An incomplete inventory did not see every page, so keep the entries it
  // could not touch instead of sweeping them and extracting them again later.
  if (config.corpus.rag.enabled && corpus.ragRecords)
    stagePrivateRag({
      projectRoot: env.projectRoot,
      writer,
      records: corpus.ragRecords,
      buildDigest: () => evidence().buildDigest,
      inventoryComplete,
      buildTimeIncomplete: Boolean(env.runtimeCorpora),
    });
  processingCache.stage(/** @type {any} */ (writer), { sweep: inventoryComplete });
  // Keep diagnostics observable for integrations and test harnesses that call
  // only the primary build hook. The late finalizer writes the same sanitized
  // payload again inside the artifact transaction for normal Astro builds.
  writeManifest(pages);
  if (processingCache.stats.reset) logger.info(describeProcessingCacheReset(processingCache.stats.reset));
  logger.info(`astro-aeo: processing cache ${processingCache.stats.hits} hit(s), ` + `${processingCache.stats.misses} miss(es), ${Date.now() - buildStarted}ms collection time`);

  return writer;
}
