// @ts-check
import { AeoConfigError } from './shared/errors.js';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isAbsolute, relative, resolve } from 'node:path';
import { lstatSync, readFileSync } from 'node:fs';
import sitemap from '@astrojs/sitemap';
import { resolveConfig } from './config/config.js';
import {
  resolveSitemapPlan,
  sitemapPathExists,
  sitemapPathMatchesRoute,
} from './discovery/sitemap/build/sitemap-plan.js';
import { onBuildDone } from './integration/build-done.js';
import { aeoRuntimeConfigPlugin } from './serving/build/virtual-plugin.js';
import {
  findNonSerializable,
  nonSerializableWarning,
  runtimeConfigProjection,
} from './serving/build/serialize.js';
import { preloadCatalogModules } from './page/build/catalogs.js';
import {
  assertInlineMarkdownRenderersSupported,
  preloadMarkdownRenderers,
  runtimeMarkdownRendererModules,
} from './renderers/build/preload-renderers.js';
import { createPluginDispatcher } from './plugins/build/dispatcher.js';
import { runtimePluginModules } from './plugins/build/runtime-modules.js';
import { createSemanticPlugin } from './semantic/semantic-plugin.js';
import { absoluteUrl } from './page/page-model.js';
import { corpusRoutePatterns } from './corpus/corpus-topology.js';
import { contentRoutesFor } from './integration/content-routes.js';
import { allowedDomainsWarning, hostnamesMissingFromAllowedDomains } from './integration/allowed-domains.js';
import { createLocaleSnapshot } from './shared/locale.js';
import {
  preloadCorpusTokenizer,
  runtimeCorpusTokenizerModule,
} from './corpus/build/preload-tokenizer.js';
import {
  INDEXNOW_PREPARE_PROVIDER,
  eligibleIndexNowOrigins,
  indexNowPaths,
  indexNowStatePathname,
  normalizeIndexNowOrigin,
} from './discovery/indexnow/build/indexnow.js';
import { parseIndexNowPrepareInput } from './discovery/indexnow/build/indexnow-state.js';
import { analyticsMiddlewarePlugin, analyticsSurface, preloadAnalytics, validateAnalyticsSurface } from './analytics/build/analytics-plugin.js';
import { edgeProviderOf } from './edge/plugin.js';
import {
  escapeViteGlobPath,
  loopbackOrigin,
  resolveRouteEntrypoint,
  runtimeMarkdownSourceEntries,
  runtimeOwnsCorpus,
} from './integration/runtime-snapshot.js';
import { canonicalRuntimePath, normalize, publicRuntimePathnames } from './integration/route-paths.js';
import {
  injectRuntimeFallbackRoutes,
  isRuntimeFallbackEntrypoint,
  redirectOwnsNotFound,
} from './integration/fallback-routes.js';
import { sitemapFinalizerIntegration } from './integration/sitemap-finalizer.js';
import { createIntegrationState } from './integration/state.js';

/**
 * @param {import('./index.js').AstroAeoConfig} [userConfig]
 * @returns {import('astro').AstroIntegration}
 */
export default function aeo(userConfig = {}) {
  const state = createIntegrationState(userConfig);
  const warnMissingAllowedDomains = () => {
    if (state.allowedDomainsWarned || !state.allowedDomainsCheck?.enabled) return;
    if (corpusRoutePatterns(state.config).length === 0) return;
    if (!runtimeOwnsCorpus(state.hasOnDemandProjectPage, state.localeSnapshot)) return;
    const missing = hostnamesMissingFromAllowedDomains(
      [state.siteUrl, ...(state.localeSnapshot?.origins ?? [])],
      state.allowedDomainsCheck.security?.allowedDomains,
    );
    if (missing.length === 0) return;
    state.allowedDomainsWarned = true;
    state.allowedDomainsCheck.logger.warn(allowedDomainsWarning(
      missing,
      Array.isArray(state.allowedDomainsCheck.security?.allowedDomains) &&
        state.allowedDomainsCheck.security.allowedDomains.length > 0,
    ));
  };

  /**
   * @returns {Record<string, unknown>}
   */
  function runtimeSnapshot() {
    const sitemapPath = state.config.discovery.robots.sitemapPath;
    const sitemapAvailable =
      Boolean(state.publicDir && sitemapPathExists(state.publicDir, sitemapPath)) ||
      sitemapPathMatchesRoute(sitemapPath, [...state.resolvedRoutePaths]);
    return {
      command: state.command,
      config: runtimeConfigProjection(state.config),
      site: { siteUrl: state.siteUrl, base: state.base, trailingSlash: state.trailingSlash, buildFormat: state.buildFormat, i18n: state.localeSnapshot },
      sitemapAvailable,
      // The build wrote real corpus bytes, so a live render would be a second and
      // worse answer. Astro exposes injectRoute only in config:setup and has no
      // removeRoute, so the fallback routes cannot be withdrawn once the project
      // turns out to be fully prerendered. The runtime declines instead.
      buildOwnsCorpora: state.command !== 'dev' && !state.hasOnDemandProjectPage,
      // The build writes gzip siblings only for a corpus it owns, so analytics lists
      // them from this one decision instead of re-deriving it.
      buildGzipsCorpus: state.command !== 'dev' && state.config.corpus.compression.gzip &&
        !runtimeOwnsCorpus(state.hasOnDemandProjectPage, state.localeSnapshot),
      // A dynamic route has no concrete pathname, so it never reaches staticPaths
      // and a live corpus would silently omit its getStaticPaths() results. Without
      // one, both answers agree and declining would only cost a working response.
      dynamicPagesUnreachable: state.hasDynamicProjectPage,
      staticPaths: [...state.runtimePagePaths],
      projectPaths: [...new Set([...state.runtimeProjectPaths, ...state.runtimePublicPaths])],
      projectPatterns: state.runtimeProjectPatterns,
      routePatterns: state.pageRoutePatterns,
      standaloneSources: {},
      pluginManifest: state.pluginDispatcher?.runtimeManifest ?? { version: 1, plugins: [] },
    };
  }

  /**
   * The development server's own listening address, as Astro reported it at
   * startup. Never derived from a request header, and never present outside
   * `astro dev`.
   * @returns {{ origin: string; nonce: string } | null}
   */
  function devLoopbackConfig() {
    return state.astroLifecycleCommand === 'dev' ? state.devLoopback : null;
  }

  /** @returns {import('./serving/build/virtual-plugin.js').DynamicRouteModuleConfig | null} */
  function dynamicRouteModuleConfig() {
    if (
      state.astroLifecycleCommand !== 'dev' ||
      !state.config ||
      state.config.pages.devDynamicDiscovery === false
    ) {
      return null;
    }
    if (state.config.pages.devDynamicDiscovery === 'hot') {
      const relativePagesDir = state.projectRoot && state.pagesDir ? relative(state.projectRoot, state.pagesDir) : '..';
      const safeRelative = relativePagesDir &&
        !isAbsolute(relativePagesDir) &&
        relativePagesDir !== '..' &&
        !/^\.\.(?:[\\/]|$)/.test(relativePagesDir);
      return {
        mode: 'hot',
        routes: [],
        projectRoot: state.projectRoot,
        // Hot discovery owns this warning: only the loader sees routes that appear
        // after the last astro:routes:resolved, and a single owner keeps the
        // message from being emitted twice when the two orders interleave.
        warnOnDemand: state.config.pages.catalogs.length === 0,
        ...(safeRelative
          ? { pagesGlob: `/${escapeViteGlobPath(relativePagesDir)}/**/*` }
          : {}),
      };
    }
    return {
      mode: 'startup',
      routes: state.initialDynamicRoutes.map((route) => ({
        ...route,
        specifier: resolveRouteEntrypoint(route.entrypoint, state.projectRoot),
      })),
    };
  }

  const integration = {
    name: 'astro-aeo',
    hooks: {
      'astro:config:setup': async ({ config: astroConfig, command: astroCommand, addMiddleware, injectRoute, updateConfig, logger }) => {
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
        state.adapterName = typeof astroConfig.adapter?.name === 'string' ? astroConfig.adapter.name : null;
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
                runtimeSnapshot,
                () => state.catalogModules.map(({ module, specifier, revalidate }) => ({ module, specifier, revalidate })),
                () => runtimeMarkdownSourceEntries(state.routeEntrypoints, state.projectRoot),
                () => runtimeMarkdownRendererModules(state.markdownRenderers),
                () => runtimePluginModules(
                  state.pluginDispatcher?.runtimeManifest ?? { version: 1, plugins: [] },
                  state.projectRoot,
                ),
                () => runtimeCorpusTokenizerModule(state.corpusTokenizer),
                dynamicRouteModuleConfig,
                devLoopbackConfig,
              ),
              ...(state.config.analytics.enabled && (!state.edgeProvider || state.command === 'dev') ? [analyticsMiddlewarePlugin(() => ({ config: state.config.analytics, surface: state.observationSurface, adapterName: state.adapterName, ...state.analyticsModule }))] : []),
            ],
          },
        });

        addMiddleware({ order: 'pre', entrypoint: 'astro-aeo/middleware' });
      },

      // The fifth lifecycle hook, and the only reason for it: Astro reports the
      // development server's bound address here, which is the one destination
      // the development loopback fallback is allowed to use.
      'astro:server:start': ({ address }) => {
        if (state.astroLifecycleCommand !== 'dev' || !address) {
          state.devLoopback = null;
          return;
        }
        state.devLoopback = { origin: loopbackOrigin(address), nonce: randomUUID() };
      },

      'astro:config:done': async ({ config: astroConfig, logger, injectTypes, buildOutput }) => {
        state.config = state.config ?? resolveConfig(state.userConfig, logger);
        state.siteUrl = astroConfig.site ? astroConfig.site.toString().replace(/\/$/, '') : '';
        state.base = astroConfig.base && astroConfig.base !== '/' ? astroConfig.base : '';
        state.trailingSlash = astroConfig.trailingSlash ?? 'ignore';
        state.buildFormat = astroConfig.build?.format === 'file' ? 'file' : 'directory';
        state.localeSnapshot = createLocaleSnapshot(astroConfig.i18n, state.siteUrl);
        state.serverOutput = buildOutput === 'server' || astroConfig.output === 'server' || state.adapterFallbacks;
        state.projectRoot = fileURLToPath(astroConfig.root);
        state.pagesDir = astroConfig.srcDir
          ? fileURLToPath(new URL('pages/', astroConfig.srcDir))
          : resolve(state.projectRoot, 'src/pages');
        state.publicDir = astroConfig.publicDir;
        state.runtimePublicPaths.clear();
        if (state.publicDir) {
          for (const pathname of publicRuntimePathnames(state.publicDir)) {
            state.runtimePublicPaths.add(pathname);
          }
        }
        state.catalogDiagnostics.length = 0;
        state.catalogModules = await preloadCatalogModules(
          state.config.pages.catalogs,
          state.projectRoot,
          logger,
          state.catalogDiagnostics,
        );
        state.rendererDiagnostics.length = 0;
        state.markdownRenderers = await preloadMarkdownRenderers(
          state.config.markdown.renderers ?? [],
          state.projectRoot,
          logger,
          state.rendererDiagnostics,
        );
        state.analyticsModule = await preloadAnalytics(state.config.analytics, state.projectRoot, logger);
        state.corpusTokenizer = await preloadCorpusTokenizer(
          state.config.corpus.tokenizer,
          state.projectRoot,
          logger,
          state.rendererDiagnostics,
        );
        assertInlineMarkdownRenderersSupported(state.config.markdown.renderers ?? [], {
          command: state.command,
          serverOutput: state.serverOutput,
          hasOnDemandPage: state.hasOnDemandProjectPage,
        });

        injectTypes({
          filename: 'astro-aeo.d.ts',
          content:
            'declare namespace App {\n' +
            '  interface Locals {\n' +
            '    /** Internal collection flag set only while Astro-AEO renders a representation. */\n' +
            '    astroAeoCollect?: boolean;\n' +
            '  }\n' +
            '}\n',
        });

        // An edge plugin is exactly how a project without an adapter negotiates.
        if (state.config.markdown.negotiation !== 'off' && !astroConfig.adapter && !state.edgeProvider) {
          logger.warn(
            `astro-aeo: markdown.negotiation is "${state.config.markdown.negotiation}" but this project has no adapter, so every route is prerendered and none can negotiate. ` +
              'Astro does not expose request headers to a prerendered route. Add an adapter and mark the routes that should negotiate with `export const prerender = false`, or set markdown.negotiation to "off". The .md companions are unaffected.',
          );
        }
        // The Node adapter rebuilds a request's URL from Host only for allowed domains,
        // so a runtime-owned corpus would see localhost and answer 404 in production.
        // Route facts may arrive before or after this hook, so both hooks run the check.
        state.allowedDomainsCheck = {
          enabled: state.command === 'build' && state.adapterName === '@astrojs/node' && Boolean(state.siteUrl),
          security: astroConfig.security,
          logger,
        };
        warnMissingAllowedDomains();
        state.sitemapState.siteUrl = state.siteUrl;
        state.sitemapState.base = state.base;
      },

      'astro:routes:resolved': ({ routes }) => {
        state.routeEntrypoints.clear();
        state.pageRoutePatterns.length = 0;
        state.resolvedRoutePaths.clear();
        state.resolvedRouteMatchers.length = 0;
        state.runtimeProjectPaths.clear();
        state.runtimeProjectPatterns.length = 0;
        state.runtimePagePaths.clear();
        state.hasOnDemandProjectPage = false;
        state.hasObservableRuntimeRoute = false;
        state.hasDynamicProjectPage = false;
        state.hasOnDemandDynamicProjectPage = false;
        state.hasPrerenderedCustom404 = false;
        state.artifactWriter = undefined;
        state.activeDiagnostics = [];
        state.runtimeCanonicalUrls.clear();
        /** @type {typeof state.initialDynamicRoutes} */
        const currentDynamicRoutes = [];
        for (const route of routes) {
          const pathname = /** @type {string | undefined} */ (route.pathname);
          const normalizedPathname = pathname ? normalize(pathname) : undefined;
          const runtimePathname = normalizedPathname
            ? canonicalRuntimePath(normalizedPathname)
            : undefined;
          const entrypoint = /** @type {string | undefined} */ (route.entrypoint);
          if (entrypoint && isRuntimeFallbackEntrypoint(entrypoint, state.projectRoot)) continue;
          const type = /** @type {string | undefined} */ (route.type);
          const origin = /** @type {string | undefined} */ (route.origin);
          const projectRoute = origin === undefined || origin === 'project';
          // Astro internal routes are implementation details, not user artifact
          // ownership. Every other route, including routes contributed by an
          // integration, must win over Astro-AEO at runtime. Our tagged fallback
          // routes returned above and are the only external routes omitted here.
          // That omission applies in `astro dev` too, where the same routes are
          // injected for a project whose 404 is a redirect.
          const ownedRoute = origin !== 'internal';
          if (ownedRoute && normalizedPathname) state.resolvedRoutePaths.add(normalizedPathname);
          if (ownedRoute && pathname && entrypoint) {
            state.routeEntrypoints.set(normalizedPathname, entrypoint);
          }
          if (ownedRoute && runtimePathname) state.runtimeProjectPaths.add(runtimePathname);
          const pattern = /** @type {RegExp | undefined} */ (
            route.patternRegex ?? (route.pattern instanceof RegExp ? route.pattern : undefined)
          );
          const routePattern = /** @type {string | undefined} */ (
            typeof route.pattern === 'string' ? route.pattern : route.route
          );
          const relativePattern = routePattern && state.base && routePattern.startsWith(`${state.base}/`)
            ? routePattern.slice(state.base.length) : routePattern;
          const contentRoute = projectRoute || (origin === 'external' && state.declaredContentRoutes.has(relativePattern));
          if (contentRoute && type === 'page' && pattern instanceof RegExp && typeof routePattern === 'string') {
            state.pageRoutePatterns.push({ pattern, routePattern });
          }
          const prerendered = /** @type {boolean | undefined} */ (
            route.isPrerendered ?? route.prerender
          );
          if (ownedRoute && (type === 'page' || type === 'endpoint') && prerendered === false) state.hasObservableRuntimeRoute = true;
          const ownsExtensionPath =
            ownedRoute &&
            !normalizedPathname &&
            pattern instanceof RegExp &&
            // The dots of a rest parameter are not a file extension: `/[...slug]` is a
            // generic page like `/[slug]`, while `/[...slug].json` does claim one.
            (type !== 'page' ||
              Boolean(routePattern && /\.[^/]+$/.test(routePattern.replace(/\[\.\.\.[^\]]*\]/g, '[rest]'))));
          // A generic dynamic page such as /[slug] is not a literal artifact
          // claim. Treating it as one would suppress every one-segment .md or
          // text artifact even though Astro's static asset layer owns those
          // emitted files. Dynamic endpoints and extension-bearing page
          // patterns remain project ownership and continue to win.
          if (ownsExtensionPath) {
            state.resolvedRouteMatchers.push({ pattern, prerendered: prerendered !== false });
            state.runtimeProjectPatterns.push(pattern);
          }
          if (
            contentRoute &&
            type === 'page' &&
            runtimePathname &&
            runtimePathname !== '/404' &&
            runtimePathname !== '/500'
          ) {
            state.runtimePagePaths.add(runtimePathname);
          }
          if (contentRoute && type === 'page' && prerendered === false) {
            state.hasOnDemandProjectPage = true;
            if (state.edgeProvider) {
              throw new Error(
                `astro-aeo: the ${state.edgeProvider} static edge plugin requires every page to be prerendered, ` +
                `but ${routePattern ?? pathname ?? 'a page route'} renders on demand.`,
              );
            }
          }
          const dynamicProjectPage = contentRoute && type === 'page' && pathname == null;
          if (dynamicProjectPage) {
            state.hasDynamicProjectPage = true;
            if (prerendered === false) state.hasOnDemandDynamicProjectPage = true;
            if (
              prerendered === true &&
              typeof entrypoint === 'string' &&
              typeof routePattern === 'string' &&
              Array.isArray(route.params) &&
              Array.isArray(route.segments)
            ) {
              currentDynamicRoutes.push({
                entrypoint,
                pattern: routePattern,
                params: route.params.filter((value) => typeof value === 'string'),
                segments: route.segments.map((segment) => Array.isArray(segment)
                  ? segment.map((part) => ({
                    content: typeof part?.content === 'string' ? part.content : '',
                    dynamic: part?.dynamic === true,
                    spread: part?.spread === true,
                  }))
                  : []),
              });
            }
          }
          if (projectRoute && normalizedPathname === '/404' && prerendered === true) {
            state.hasPrerenderedCustom404 = true;
          }
        }
        warnMissingAllowedDomains();
        if (state.config.analytics.enabled && state.command !== 'dev' && !state.hasObservableRuntimeRoute && !state.edgeProvider) {
          throw new AeoConfigError('astro-aeo: enabled analytics requires an observable on-demand route middleware or an explicitly declared static edge surface. Integration configuration does not install deployment handlers.');
        }
        assertInlineMarkdownRenderersSupported(state.config.markdown.renderers ?? [], {
          command: state.command,
          serverOutput: state.serverOutput,
          hasOnDemandPage: state.hasOnDemandProjectPage,
        });
        if (state.astroLifecycleCommand === 'dev' && !state.initialDynamicRoutesCaptured) {
          state.initialDynamicRoutes = currentDynamicRoutes;
          state.initialDynamicRoutesCaptured = true;
        }
        if (state.astroLifecycleCommand === 'dev' && state.config.pages.catalogs.length === 0) {
          // Both conditions can hold at once, and they describe different gaps,
          // so neither message shadows the other.
          if (
            state.hasOnDemandDynamicProjectPage &&
            state.config.pages.devDynamicDiscovery !== 'hot' &&
            !state.developmentOnDemandWarningEmitted
          ) {
            state.developmentOnDemandWarningEmitted = true;
            state.integrationLogger?.warn(
              'astro-aeo: on-demand dynamic page routes require pages.catalogs for development corpus enumeration.',
            );
          }
          if (
            state.config.pages.devDynamicDiscovery === false &&
            state.hasDynamicProjectPage &&
            !state.developmentDiscoveryWarningEmitted
          ) {
            state.developmentDiscoveryWarningEmitted = true;
            state.integrationLogger?.warn(
              'astro-aeo: the development corpus is incomplete because pages.devDynamicDiscovery is false and no pages.catalogs module is configured.',
            );
          }
        }
      },

      'astro:build:done': async (options) => {
        // Merge here, after catalog preflight is guaranteed to have completed,
        // so the result does not depend on the order Astro runs config:done and
        // routes:resolved in. Keeping the route array catalog-free means neither
        // order can add the same diagnostics twice.

        // An on-demand page route is the only thing that puts pages outside the
        // build's reach. Adapter presence is not evidence: injectRuntimeFallbackRoutes
        // marks its own routes `prerender: false`, which promotes this build to server
        // output, so reading `buildOutput` back would be self-fulfilling.
        //
        // More than one configured origin also keeps the runtime authoritative: one
        // static file cannot be correct for every host it answers on. Astro rejects
        // prerendered routes under i18n.domains, so this only reaches a domains
        // project whose pages all come from catalogs.
        const corpusOwnedByRuntime = runtimeOwnsCorpus(state.hasOnDemandProjectPage, state.localeSnapshot);
        /** @type {import('./index.js').Diagnostic[]} */
        const routeDiagnostics = [];
        if (
          corpusOwnedByRuntime &&
          state.hasDynamicProjectPage &&
          state.config.pages.catalogs.length === 0
        ) {
          routeDiagnostics.push({
            version: 1,
            code: 'dynamic-routes-unindexed',
            severity: 'warning',
            message:
              'Request-time middleware owns the corpus for this build, so dynamic page routes cannot be enumerated without a pages.catalogs module.',
          });
          state.integrationLogger?.warn(
            'astro-aeo: this build renders a page on demand, so request-time middleware owns the corpus. Dynamic page routes need pages.catalogs to appear in llms.txt and llms-full.txt.',
          );
        }
        if (state.hasPrerenderedCustom404 && state.config.markdown.negotiation !== 'off') {
          routeDiagnostics.push({
            version: 1,
            code: 'prerendered-custom-404-negotiation',
            severity: 'warning',
            pathname: '/404',
            message:
              'A prerendered custom 404 cannot inspect Accept headers; direct .md requests remain available.',
          });
          state.integrationLogger?.warn(
            'astro-aeo: the custom /404 route is prerendered and cannot negotiate Markdown. Keep direct .md companions, or render the 404 on demand.',
          );
        }
        const diagnostics = [
          ...state.catalogDiagnostics,
          ...state.rendererDiagnostics,
          ...routeDiagnostics,
        ];
        state.activeDiagnostics = diagnostics;
        state.runtimeCanonicalUrls.clear();
        if (state.siteUrl) {
          for (const pathname of state.runtimePagePaths) {
            try {
              state.runtimeCanonicalUrls.add(absoluteUrl(state.siteUrl, state.base, pathname, state.trailingSlash));
            } catch {
              // Skip paths that cannot form a canonical absolute URL.
            }
          }
          for (const page of options.pages ?? []) {
            const pathname = typeof page?.pathname === 'string' ? page.pathname : null;
            if (!pathname) continue;
            try {
              state.runtimeCanonicalUrls.add(absoluteUrl(state.siteUrl, state.base, pathname, state.trailingSlash));
            } catch {
              // Skip paths that cannot form a canonical absolute URL.
            }
          }
        }
        state.artifactWriter = await onBuildDone(state.config, /** @type {any} */ (options), {
          siteUrl: state.siteUrl,
          base: state.base,
          trailingSlash: state.trailingSlash,
          buildFormat: state.buildFormat,
          projectRoot: state.projectRoot,
          routeEntrypoints: state.routeEntrypoints,
          routePatterns: state.pageRoutePatterns,
          resolvedRoutePaths: state.resolvedRoutePaths,
          resolvedRouteMatchers: state.resolvedRouteMatchers,
          publicDir: state.publicDir,
          diagnostics,
          runtimeCorpora: corpusOwnedByRuntime,
          onDemandPages: state.hasOnDemandProjectPage,
          catalogModules: state.catalogModules,
          markdownRenderers: state.markdownRenderers,
          corpusTokenizer: state.corpusTokenizer?.implementation,
          pluginDispatcher: state.pluginDispatcher,
          i18n: state.localeSnapshot,
          edgeProvider: state.edgeProvider,
          adapterName: state.adapterName,
          serverOutput: state.serverOutput,
        });
      },
    },
  };
  state.integration = integration;
  Object.defineProperty(integration, INDEXNOW_PREPARE_PROVIDER, {
    enumerable: false,
    value: ({ root, astroConfig }) => {
      const resolved = resolveConfig(state.userConfig);
      if (!resolved.discovery.indexNow.enabled) {
        throw new Error('astro-aeo: discovery.indexNow.enabled is false in the loaded config');
      }
      const path = indexNowPaths(root).prepareInput;
      const stat = lstatSync(path);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error('astro-aeo: the cached IndexNow prepare input is not a safe regular file');
      }
      const cached = parseIndexNowPrepareInput(JSON.parse(readFileSync(path, 'utf8')));
      const nextBase = astroConfig?.base && astroConfig.base !== '/' ? astroConfig.base : '';
      const configured = new Map(resolved.discovery.indexNow.origins.map((item) => [item.origin, item]));
      // The cached input records the origins the build could notify. Configuration
      // may have retired one since, including an Astro i18n domain that never
      // carried an override, and retained cache state is scoped against this set.
      // Recompute it from the config just loaded; keep the cached set only when
      // this config names no usable site to recompute from.
      let eligibleOrigins;
      try {
        eligibleOrigins = [...eligibleIndexNowOrigins({
          primaryOrigin: normalizeIndexNowOrigin(String(astroConfig?.site ?? '')),
          i18nOrigins: createLocaleSnapshot(astroConfig?.i18n, String(astroConfig?.site ?? '')).origins,
          overrides: resolved.discovery.indexNow.origins,
          mode: resolved.discovery.indexNow.state,
        })].sort();
      } catch { eligibleOrigins = cached.eligibleOrigins; }
      const origins = cached.origins.map((item) => {
        const override = configured.get(item.origin);
        return {
          origin: item.origin,
          ...(override?.key ? { key: override.key } : {}),
          ...(override?.keyLocation ? { keyLocation: override.keyLocation } : {}),
          ...(item.targetDigest ? { targetDigest: item.targetDigest } : {}),
        };
      });
      for (const item of resolved.discovery.indexNow.origins) {
        if (!origins.some((candidate) => candidate.origin === item.origin)) origins.push({ ...item });
      }
      return {
        ...cached,
        projectRoot: root,
        mode: resolved.discovery.indexNow.state,
        submit: resolved.discovery.indexNow.submit,
        strict: resolved.discovery.indexNow.strict,
        base: nextBase,
        statePathname: indexNowStatePathname(nextBase),
        key: resolved.discovery.indexNow.key,
        ...(resolved.discovery.indexNow.keyLocation
          ? { keyLocation: resolved.discovery.indexNow.keyLocation }
          : { keyLocation: undefined }),
        ...(eligibleOrigins ? { eligibleOrigins } : { eligibleOrigins: undefined }),
        origins,
      };
    },
  });
  return integration;
}
