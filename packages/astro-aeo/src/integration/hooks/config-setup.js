// @ts-check
import { fileURLToPath } from 'node:url';
import sitemap from '@astrojs/sitemap';
import { resolveConfig } from '../../config/config.js';
import { resolveSitemapPlan } from '../../discovery/sitemap/build/sitemap-plan.js';
import { aeoRuntimeConfigPlugin } from '../../serving/build/virtual-plugin.js';
import {
  findNonSerializable,
  nonSerializableWarning,
  runtimeConfigProjection,
} from '../../serving/build/serialize.js';
import { runtimeMarkdownRendererModules } from '../../renderers/build/preload-renderers.js';
import { createPluginDispatcher } from '../../plugins/build/dispatcher.js';
import { runtimePluginModules } from '../../plugins/build/runtime-modules.js';
import { createSemanticPlugin } from '../../semantic/semantic-plugin.js';
import { contentRoutesFor } from '../content-routes.js';
import { runtimeCorpusTokenizerModule } from '../../corpus/build/preload-tokenizer.js';
import {
  analyticsMiddlewarePlugin,
  analyticsSurface,
  validateAnalyticsSurface,
} from '../../analytics/build/analytics-plugin.js';
import { edgeProviderOf } from '../../edge/plugin.js';
import {
  devLoopbackConfig,
  dynamicRouteModuleConfig,
  runtimeMarkdownSourceEntries,
  runtimeSnapshot,
} from '../runtime-snapshot.js';
import { injectRuntimeFallbackRoutes, redirectOwnsNotFound } from '../fallback-routes.js';
import { sitemapFinalizerIntegration } from '../sitemap-finalizer.js';

/** @typedef {import('../state.js').IntegrationState} IntegrationState */

/**
 * The `astro:config:setup` hook of `aeo()`.
 * @param {IntegrationState} state
 * @param {import('astro').HookParameters<'astro:config:setup'>} args
 */
export async function onConfigSetup(
  state,
  { config: astroConfig, command: astroCommand, addMiddleware, injectRoute, updateConfig, logger },
) {
  state.config = resolveConfig(state.userConfig, logger);
  state.integrationLogger = logger;
  state.astroLifecycleCommand = astroCommand;
  state.developmentOnDemandWarningEmitted = false;
  state.developmentDiscoveryWarningEmitted = false;
  state.devLoopback = null;
  state.initialDynamicRoutesCaptured = false;
  state.initialDynamicRoutes = [];
  if (astroConfig.root) state.projectRoot = fileURLToPath(astroConfig.root);
  const nonSerializable = findNonSerializable(runtimeConfigProjection(state.config));
  if (nonSerializable.length > 0) logger.warn(nonSerializableWarning(nonSerializable));
  state.command = astroCommand === 'dev' ? 'dev' : astroCommand === 'preview' ? 'preview' : 'build';
  state.pluginDispatcher = await createPluginDispatcher({
    command: state.command,
    plugins: state.config.plugins,
    internalPlugins: [createSemanticPlugin(state.config)],
  });
  const hasUserSitemap = (astroConfig.integrations ?? []).some(
    (i) => i && i.name === '@astrojs/sitemap',
  );
  const plan = resolveSitemapPlan({
    mode: state.config.discovery.sitemap.mode,
    hasUserSitemap,
    hasSite: Boolean(astroConfig.site),
  });
  if (plan.warning) logger.warn(plan.warning);
  state.sitemapState.expected = plan.expected;

  state.adapterFallbacks = Boolean(astroConfig.adapter);
  state.declaredContentRoutes.clear();
  const declaredBase = (astroConfig.base ?? '').replace(/\/$/, '');
  for (const pattern of contentRoutesFor(state.integration)) {
    state.declaredContentRoutes.add(pattern);
    if (declaredBase) state.declaredContentRoutes.add(`${declaredBase}${pattern}`);
  }
  state.adapterName =
    typeof astroConfig.adapter?.name === 'string' ? astroConfig.adapter.name : null;
  state.edgeProvider = edgeProviderOf(state.config.plugins);
  state.observationSurface = analyticsSurface(state.adapterName, state.command);
  validateAnalyticsSurface(state.config.analytics, state.observationSurface, state.adapterName);
  // Static edge negotiation exists for sites with no server. The gate reads the
  // adapter the project configured, never `serverOutput`, which Astro-AEO's own
  // fallback routes turn on for any adapter.
  if (state.edgeProvider && astroConfig.adapter) {
    throw new Error(
      `astro-aeo: the ${state.edgeProvider} static edge plugin is for sites without an adapter. ` +
        'This project configures one, so the Astro middleware already negotiates: remove the edge plugin.',
    );
  }
  if (state.edgeProvider && state.config.markdown.negotiation === 'off') {
    throw new Error(
      `astro-aeo: the ${state.edgeProvider} static edge plugin needs markdown.negotiation set to "response" or "redirect".`,
    );
  }
  // A generated artifact is a middleware claim, not a route, so Astro's router
  // treats its path as unmatched and falls back to `/404`. A page or endpoint
  // there still dispatches middleware, which is why an ordinary development
  // server serves artifacts with nothing injected. A redirect there does not:
  // Astro answers redirect routes in its routing layer, before middleware, so
  // every artifact path becomes that redirect and Astro-AEO is never asked.
  // Those projects need the same concrete routes an adapter build receives.
  //
  // This stays separate from `adapterFallbacks`, which also promotes a build to
  // server output: `astro dev` must imply nothing about the build.
  const devFallbackRoutes = state.command === 'dev' && redirectOwnsNotFound(astroConfig);
  if ((state.adapterFallbacks || devFallbackRoutes) && injectRoute) {
    const runtimeClaims = state.pluginDispatcher.runtimeManifest.plugins.flatMap(
      (plugin) => plugin.claims,
    );
    // `astro:config:done` is where `pagesDir` is normally recorded, and that runs
    // after the only hook exposing `injectRoute`. Derive it here for the one
    // question injection has to answer.
    const setupPagesDir = astroConfig.srcDir
      ? fileURLToPath(new URL('pages/', astroConfig.srcDir))
      : '';
    injectRuntimeFallbackRoutes(
      state.config,
      injectRoute,
      runtimeClaims,
      state.command === 'dev',
      setupPagesDir,
    );
  }

  const added = [];
  if (plan.register) {
    added.push(sitemap(/** @type {any} */ (state.config.discovery.sitemap.options)));
  }
  added.push(
    sitemapFinalizerIntegration(
      state.config,
      state.sitemapState,
      () => ({
        routePaths: state.resolvedRoutePaths,
        routeMatchers: state.resolvedRouteMatchers,
        publicDir: state.publicDir,
        runtimeUrls: state.runtimeCanonicalUrls,
      }),
      () => state.artifactWriter,
      (diagnostic) => state.activeDiagnostics.push(diagnostic),
    ),
  );
  updateConfig({
    integrations: added,
    vite: {
      plugins: [
        aeoRuntimeConfigPlugin(
          () => runtimeSnapshot(state),
          () =>
            state.catalogModules.map(({ module, specifier, revalidate }) => ({
              module,
              specifier,
              revalidate,
            })),
          () => runtimeMarkdownSourceEntries(state.routeEntrypoints, state.projectRoot),
          () => runtimeMarkdownRendererModules(state.markdownRenderers),
          () =>
            runtimePluginModules(
              /** @type {Parameters<typeof runtimePluginModules>[0]} */ (
                state.pluginDispatcher?.runtimeManifest ?? { version: 1, plugins: [] }
              ),
              state.projectRoot,
            ),
          () => runtimeCorpusTokenizerModule(state.corpusTokenizer),
          () => dynamicRouteModuleConfig(state),
          () => devLoopbackConfig(state),
        ),
        ...(state.config.analytics.enabled && (!state.edgeProvider || state.command === 'dev')
          ? [
              analyticsMiddlewarePlugin(() => ({
                config: state.config.analytics,
                surface: state.observationSurface,
                adapterName: state.adapterName,
                ...state.analyticsModule,
              })),
            ]
          : []),
      ],
    },
  });

  addMiddleware({ order: 'pre', entrypoint: 'astro-aeo/middleware' });
}
