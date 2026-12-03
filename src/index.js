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
import { createArtifactWriter } from './output/build/artifacts.js';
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

/**
 * @param {import('./index.js').AstroAeoConfig} [userConfig]
 * @returns {import('astro').AstroIntegration}
 */
export default function aeo(userConfig = {}) {
  /** @type {ReturnType<typeof resolveConfig>} */
  let config;
  let siteUrl = '';
  let base = '';
  /** @type {'always'|'never'|'ignore'} */
  let trailingSlash = 'ignore';
  /** @type {'directory'|'file'} */
  let buildFormat = 'directory';
  let projectRoot = '';
  let pagesDir = '';
  let localeSnapshot = createLocaleSnapshot(undefined);
  /** @type {URL | undefined} */
  let publicDir;
  /** @type {'dev'|'build'|'preview'} */
  let command = 'build';
  /** @type {'dev'|'build'|'preview'|'sync'} */
  let astroLifecycleCommand = 'build';
  const sitemapState = {
    expected: false,
    siteUrl: '',
    base: '',
  };
  /** @type {Map<string, string>} */
  const routeEntrypoints = new Map();
  /** @type {{ pattern: RegExp; routePattern: string }[]} */
  const pageRoutePatterns = [];
  /** @type {Set<string>} */
  const resolvedRoutePaths = new Set();
  /** @type {{ pattern: RegExp; prerendered: boolean }[]} */
  const resolvedRouteMatchers = [];
  /** @type {Set<string>} */
  const runtimeProjectPaths = new Set();
  /** @type {Set<string>} */
  const runtimePublicPaths = new Set();
  /** @type {RegExp[]} */
  const runtimeProjectPatterns = [];
  /** @type {Set<string>} */
  const runtimePagePaths = new Set();
  let serverOutput = false;
  let adapterFallbacks = false;
  let hasOnDemandProjectPage = false;
  /** @type {{ enabled: boolean, security: any, logger: { warn(message: string): void } } | undefined} */
  let allowedDomainsCheck;
  let allowedDomainsWarned = false;
  const warnMissingAllowedDomains = () => {
    if (allowedDomainsWarned || !allowedDomainsCheck?.enabled) return;
    if (corpusRoutePatterns(config).length === 0) return;
    if (!runtimeOwnsCorpus(hasOnDemandProjectPage, localeSnapshot)) return;
    const missing = hostnamesMissingFromAllowedDomains(
      [siteUrl, ...(localeSnapshot?.origins ?? [])],
      allowedDomainsCheck.security?.allowedDomains,
    );
    if (missing.length === 0) return;
    allowedDomainsWarned = true;
    allowedDomainsCheck.logger.warn(allowedDomainsWarning(
      missing,
      Array.isArray(allowedDomainsCheck.security?.allowedDomains) &&
        allowedDomainsCheck.security.allowedDomains.length > 0,
    ));
  };
  let hasObservableRuntimeRoute = false;
  const declaredContentRoutes = new Set();
  /** @type {ReturnType<typeof edgeProviderOf>} */
  let edgeProvider = null;
  /** @type {{ specifier?: string; failed?: boolean }} */
  let analyticsModule = {};
  /** @type {import('./analytics.js').AnalyticsSurface} */
  let observationSurface = 'astro';
  /** @type {string | null} */
  let adapterName = null;
  let hasDynamicProjectPage = false;
  let hasOnDemandDynamicProjectPage = false;
  let hasPrerenderedCustom404 = false;
  // Two independent latches. One shared flag let whichever message fired first
  // suppress the other, so a project with both an on-demand dynamic page and
  // `devDynamicDiscovery: false` never heard about the second problem.
  let developmentOnDemandWarningEmitted = false;
  let developmentDiscoveryWarningEmitted = false;
  let initialDynamicRoutesCaptured = false;
  /** @type {{ origin: string; nonce: string } | null} */
  let devLoopback = null;
  /** @type {{ entrypoint: string; pattern: string; params: string[]; segments: Array<Array<{ content: string; dynamic: boolean; spread: boolean }>> }[]} */
  let initialDynamicRoutes = [];
  /** @type {import('./index.js').Diagnostic[]} */
  const buildDiagnostics = [];
  /** @type {import('./index.js').Diagnostic[]} */
  const catalogDiagnostics = [];
  /** @type {import('./index.js').Diagnostic[]} */
  const rendererDiagnostics = [];
  /** Live diagnostics bag passed to the artifact writer and sitemap finalizer. */
  /** @type {import('./index.js').Diagnostic[]} */
  let activeDiagnostics = [];
  /** Absolute canonical URLs accepted by sitemap validation for runtime pages. */
  /** @type {Set<string>} */
  const runtimeCanonicalUrls = new Set();
  /** @type {{ module: string; specifier: string; namespace: any }[]} */
  let catalogModules = [];
  /** @type {import('./renderers/build/preload-renderers.js').LoadedMarkdownRenderer[]} */
  let markdownRenderers = [];
  /** @type {import('./corpus/build/preload-tokenizer.js').LoadedCorpusTokenizer | undefined} */
  let corpusTokenizer;
  /** @type {{ warn: (message: string) => void } | undefined} */
  let integrationLogger;
  /** @type {ReturnType<typeof createArtifactWriter> | undefined} */
  let artifactWriter;
  /** @type {Awaited<ReturnType<typeof createPluginDispatcher>> | undefined} */
  let pluginDispatcher;

  /**
   * @returns {Record<string, unknown>}
   */
  function runtimeSnapshot() {
    const sitemapPath = config.discovery.robots.sitemapPath;
    const sitemapAvailable =
      Boolean(publicDir && sitemapPathExists(publicDir, sitemapPath)) ||
      sitemapPathMatchesRoute(sitemapPath, [...resolvedRoutePaths]);
    return {
      command,
      config: runtimeConfigProjection(config),
      site: { siteUrl, base, trailingSlash, buildFormat, i18n: localeSnapshot },
      sitemapAvailable,
      // The build wrote real corpus bytes, so a live render would be a second and
      // worse answer. Astro exposes injectRoute only in config:setup and has no
      // removeRoute, so the fallback routes cannot be withdrawn once the project
      // turns out to be fully prerendered. The runtime declines instead.
      buildOwnsCorpora: command !== 'dev' && !hasOnDemandProjectPage,
      // The build writes gzip siblings only for a corpus it owns, so analytics lists
      // them from this one decision instead of re-deriving it.
      buildGzipsCorpus: command !== 'dev' && config.corpus.compression.gzip &&
        !runtimeOwnsCorpus(hasOnDemandProjectPage, localeSnapshot),
      // A dynamic route has no concrete pathname, so it never reaches staticPaths
      // and a live corpus would silently omit its getStaticPaths() results. Without
      // one, both answers agree and declining would only cost a working response.
      dynamicPagesUnreachable: hasDynamicProjectPage,
      staticPaths: [...runtimePagePaths],
      projectPaths: [...new Set([...runtimeProjectPaths, ...runtimePublicPaths])],
      projectPatterns: runtimeProjectPatterns,
      routePatterns: pageRoutePatterns,
      standaloneSources: {},
      pluginManifest: pluginDispatcher?.runtimeManifest ?? { version: 1, plugins: [] },
    };
  }

  /**
   * The development server's own listening address, as Astro reported it at
   * startup. Never derived from a request header, and never present outside
   * `astro dev`.
   * @returns {{ origin: string; nonce: string } | null}
   */
  function devLoopbackConfig() {
    return astroLifecycleCommand === 'dev' ? devLoopback : null;
  }

  /** @returns {import('./serving/build/virtual-plugin.js').DynamicRouteModuleConfig | null} */
  function dynamicRouteModuleConfig() {
    if (
      astroLifecycleCommand !== 'dev' ||
      !config ||
      config.pages.devDynamicDiscovery === false
    ) {
      return null;
    }
    if (config.pages.devDynamicDiscovery === 'hot') {
      const relativePagesDir = projectRoot && pagesDir ? relative(projectRoot, pagesDir) : '..';
      const safeRelative = relativePagesDir &&
        !isAbsolute(relativePagesDir) &&
        relativePagesDir !== '..' &&
        !/^\.\.(?:[\\/]|$)/.test(relativePagesDir);
      return {
        mode: 'hot',
        routes: [],
        projectRoot,
        // Hot discovery owns this warning: only the loader sees routes that appear
        // after the last astro:routes:resolved, and a single owner keeps the
        // message from being emitted twice when the two orders interleave.
        warnOnDemand: config.pages.catalogs.length === 0,
        ...(safeRelative
          ? { pagesGlob: `/${escapeViteGlobPath(relativePagesDir)}/**/*` }
          : {}),
      };
    }
    return {
      mode: 'startup',
      routes: initialDynamicRoutes.map((route) => ({
        ...route,
        specifier: resolveRouteEntrypoint(route.entrypoint, projectRoot),
      })),
    };
  }

  const integration = {
    name: 'astro-aeo',
    hooks: {
      'astro:config:setup': async ({ config: astroConfig, command: astroCommand, addMiddleware, injectRoute, updateConfig, logger }) => {
        config = resolveConfig(userConfig, logger);
        integrationLogger = logger;
        astroLifecycleCommand = astroCommand;
        developmentOnDemandWarningEmitted = false;
        developmentDiscoveryWarningEmitted = false;
        devLoopback = null;
        initialDynamicRoutesCaptured = false;
        initialDynamicRoutes = [];
        if (astroConfig.root) projectRoot = fileURLToPath(astroConfig.root);
        const nonSerializable = findNonSerializable(runtimeConfigProjection(config));
        if (nonSerializable.length > 0) logger.warn(nonSerializableWarning(nonSerializable));
        command = astroCommand === 'dev' ? 'dev' : astroCommand === 'preview' ? 'preview' : 'build';
        pluginDispatcher = await createPluginDispatcher({
          command,
          plugins: config.plugins,
          internalPlugins: [createSemanticPlugin(config)],
        });
        const hasUserSitemap = (astroConfig.integrations ?? []).some(
          (i) => i && i.name === '@astrojs/sitemap',
        );
        const plan = resolveSitemapPlan({
          mode: config.discovery.sitemap.mode,
          hasUserSitemap,
          hasSite: Boolean(astroConfig.site),
        });
        if (plan.warning) logger.warn(plan.warning);
        sitemapState.expected = plan.expected;

        adapterFallbacks = Boolean(astroConfig.adapter);
        declaredContentRoutes.clear();
        const declaredBase = (astroConfig.base ?? '').replace(/\/$/, '');
        for (const pattern of contentRoutesFor(integration)) {
          declaredContentRoutes.add(pattern);
          if (declaredBase) declaredContentRoutes.add(`${declaredBase}${pattern}`);
        }
        adapterName = typeof astroConfig.adapter?.name === 'string' ? astroConfig.adapter.name : null;
        edgeProvider = edgeProviderOf(config.plugins);
        observationSurface = analyticsSurface(adapterName, command);
        validateAnalyticsSurface(config.analytics, observationSurface, adapterName);
        // Static edge negotiation exists for sites with no server. The gate reads the
        // adapter the project configured, never `serverOutput`, which Astro-AEO's own
        // fallback routes turn on for any adapter.
        if (edgeProvider && astroConfig.adapter) {
          throw new Error(
            `astro-aeo: the ${edgeProvider} static edge plugin is for sites without an adapter. ` +
            'This project configures one, so the Astro middleware already negotiates: remove the edge plugin.',
          );
        }
        if (edgeProvider && config.markdown.negotiation === 'off') {
          throw new Error(
            `astro-aeo: the ${edgeProvider} static edge plugin needs markdown.negotiation set to "response" or "redirect".`,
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
        const devFallbackRoutes = command === 'dev' && redirectOwnsNotFound(astroConfig);
        if ((adapterFallbacks || devFallbackRoutes) && injectRoute) {
          const runtimeClaims = pluginDispatcher.runtimeManifest.plugins.flatMap(
            (plugin) => plugin.claims,
          );
          // `astro:config:done` is where `pagesDir` is normally recorded, and that runs
          // after the only hook exposing `injectRoute`. Derive it here for the one
          // question injection has to answer.
          const setupPagesDir = astroConfig.srcDir
            ? fileURLToPath(new URL('pages/', astroConfig.srcDir))
            : '';
          injectRuntimeFallbackRoutes(
            config,
            injectRoute,
            runtimeClaims,
            command === 'dev',
            setupPagesDir,
          );
        }

        const added = [];
        if (plan.register) {
          added.push(sitemap(/** @type {any} */ (config.discovery.sitemap.options)));
        }
        added.push(
          sitemapFinalizerIntegration(
            config,
            sitemapState,
            () => ({
              routePaths: resolvedRoutePaths,
              routeMatchers: resolvedRouteMatchers,
              publicDir,
              runtimeUrls: runtimeCanonicalUrls,
            }),
            () => artifactWriter,
            (diagnostic) => activeDiagnostics.push(diagnostic),
          ),
        );
        updateConfig({
          integrations: added,
          vite: {
            plugins: [
              aeoRuntimeConfigPlugin(
                runtimeSnapshot,
                () => catalogModules.map(({ module, specifier, revalidate }) => ({ module, specifier, revalidate })),
                () => runtimeMarkdownSourceEntries(routeEntrypoints, projectRoot),
                () => runtimeMarkdownRendererModules(markdownRenderers),
                () => runtimePluginModules(
                  pluginDispatcher?.runtimeManifest ?? { version: 1, plugins: [] },
                  projectRoot,
                ),
                () => runtimeCorpusTokenizerModule(corpusTokenizer),
                dynamicRouteModuleConfig,
                devLoopbackConfig,
              ),
              ...(config.analytics.enabled && (!edgeProvider || command === 'dev') ? [analyticsMiddlewarePlugin(() => ({ config: config.analytics, surface: observationSurface, adapterName, ...analyticsModule }))] : []),
            ],
          },
        });

        addMiddleware({ order: 'pre', entrypoint: 'astro-aeo/middleware' });
      },

      // The fifth lifecycle hook, and the only reason for it: Astro reports the
      // development server's bound address here, which is the one destination
      // the development loopback fallback is allowed to use.
      'astro:server:start': ({ address }) => {
        if (astroLifecycleCommand !== 'dev' || !address) {
          devLoopback = null;
          return;
        }
        devLoopback = { origin: loopbackOrigin(address), nonce: randomUUID() };
      },

      'astro:config:done': async ({ config: astroConfig, logger, injectTypes, buildOutput }) => {
        config = config ?? resolveConfig(userConfig, logger);
        siteUrl = astroConfig.site ? astroConfig.site.toString().replace(/\/$/, '') : '';
        base = astroConfig.base && astroConfig.base !== '/' ? astroConfig.base : '';
        trailingSlash = astroConfig.trailingSlash ?? 'ignore';
        buildFormat = astroConfig.build?.format === 'file' ? 'file' : 'directory';
        localeSnapshot = createLocaleSnapshot(astroConfig.i18n, siteUrl);
        serverOutput = buildOutput === 'server' || astroConfig.output === 'server' || adapterFallbacks;
        projectRoot = fileURLToPath(astroConfig.root);
        pagesDir = astroConfig.srcDir
          ? fileURLToPath(new URL('pages/', astroConfig.srcDir))
          : resolve(projectRoot, 'src/pages');
        publicDir = astroConfig.publicDir;
        runtimePublicPaths.clear();
        if (publicDir) {
          for (const pathname of publicRuntimePathnames(publicDir)) {
            runtimePublicPaths.add(pathname);
          }
        }
        catalogDiagnostics.length = 0;
        catalogModules = await preloadCatalogModules(
          config.pages.catalogs,
          projectRoot,
          logger,
          catalogDiagnostics,
        );
        rendererDiagnostics.length = 0;
        markdownRenderers = await preloadMarkdownRenderers(
          config.markdown.renderers ?? [],
          projectRoot,
          logger,
          rendererDiagnostics,
        );
        analyticsModule = await preloadAnalytics(config.analytics, projectRoot, logger);
        corpusTokenizer = await preloadCorpusTokenizer(
          config.corpus.tokenizer,
          projectRoot,
          logger,
          rendererDiagnostics,
        );
        assertInlineMarkdownRenderersSupported(config.markdown.renderers ?? [], {
          command,
          serverOutput,
          hasOnDemandPage: hasOnDemandProjectPage,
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
        if (config.markdown.negotiation !== 'off' && !astroConfig.adapter && !edgeProvider) {
          logger.warn(
            `astro-aeo: markdown.negotiation is "${config.markdown.negotiation}" but this project has no adapter, so every route is prerendered and none can negotiate. ` +
              'Astro does not expose request headers to a prerendered route. Add an adapter and mark the routes that should negotiate with `export const prerender = false`, or set markdown.negotiation to "off". The .md companions are unaffected.',
          );
        }
        // The Node adapter rebuilds a request's URL from Host only for allowed domains,
        // so a runtime-owned corpus would see localhost and answer 404 in production.
        // Route facts may arrive before or after this hook, so both hooks run the check.
        allowedDomainsCheck = {
          enabled: command === 'build' && adapterName === '@astrojs/node' && Boolean(siteUrl),
          security: astroConfig.security,
          logger,
        };
        warnMissingAllowedDomains();
        sitemapState.siteUrl = siteUrl;
        sitemapState.base = base;
      },

      'astro:routes:resolved': ({ routes }) => {
        routeEntrypoints.clear();
        pageRoutePatterns.length = 0;
        resolvedRoutePaths.clear();
        resolvedRouteMatchers.length = 0;
        runtimeProjectPaths.clear();
        runtimeProjectPatterns.length = 0;
        runtimePagePaths.clear();
        hasOnDemandProjectPage = false;
        hasObservableRuntimeRoute = false;
        hasDynamicProjectPage = false;
        hasOnDemandDynamicProjectPage = false;
        hasPrerenderedCustom404 = false;
        artifactWriter = undefined;
        buildDiagnostics.length = 0;
        activeDiagnostics = [];
        runtimeCanonicalUrls.clear();
        /** @type {typeof initialDynamicRoutes} */
        const currentDynamicRoutes = [];
        for (const route of routes) {
          const pathname = /** @type {string | undefined} */ (route.pathname);
          const normalizedPathname = pathname ? normalize(pathname) : undefined;
          const runtimePathname = normalizedPathname
            ? canonicalRuntimePath(normalizedPathname)
            : undefined;
          const entrypoint = /** @type {string | undefined} */ (route.entrypoint);
          if (entrypoint && isRuntimeFallbackEntrypoint(entrypoint, projectRoot)) continue;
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
          if (ownedRoute && normalizedPathname) resolvedRoutePaths.add(normalizedPathname);
          if (ownedRoute && pathname && entrypoint) {
            routeEntrypoints.set(normalizedPathname, entrypoint);
          }
          if (ownedRoute && runtimePathname) runtimeProjectPaths.add(runtimePathname);
          const pattern = /** @type {RegExp | undefined} */ (
            route.patternRegex ?? (route.pattern instanceof RegExp ? route.pattern : undefined)
          );
          const routePattern = /** @type {string | undefined} */ (
            typeof route.pattern === 'string' ? route.pattern : route.route
          );
          const relativePattern = routePattern && base && routePattern.startsWith(`${base}/`)
            ? routePattern.slice(base.length) : routePattern;
          const contentRoute = projectRoute || (origin === 'external' && declaredContentRoutes.has(relativePattern));
          if (contentRoute && type === 'page' && pattern instanceof RegExp && typeof routePattern === 'string') {
            pageRoutePatterns.push({ pattern, routePattern });
          }
          const prerendered = /** @type {boolean | undefined} */ (
            route.isPrerendered ?? route.prerender
          );
          if (ownedRoute && (type === 'page' || type === 'endpoint') && prerendered === false) hasObservableRuntimeRoute = true;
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
            resolvedRouteMatchers.push({ pattern, prerendered: prerendered !== false });
            runtimeProjectPatterns.push(pattern);
          }
          if (
            contentRoute &&
            type === 'page' &&
            runtimePathname &&
            runtimePathname !== '/404' &&
            runtimePathname !== '/500'
          ) {
            runtimePagePaths.add(runtimePathname);
          }
          if (contentRoute && type === 'page' && prerendered === false) {
            hasOnDemandProjectPage = true;
            if (edgeProvider) {
              throw new Error(
                `astro-aeo: the ${edgeProvider} static edge plugin requires every page to be prerendered, ` +
                `but ${routePattern ?? pathname ?? 'a page route'} renders on demand.`,
              );
            }
          }
          const dynamicProjectPage = contentRoute && type === 'page' && pathname == null;
          if (dynamicProjectPage) {
            hasDynamicProjectPage = true;
            if (prerendered === false) hasOnDemandDynamicProjectPage = true;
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
            hasPrerenderedCustom404 = true;
          }
        }
        warnMissingAllowedDomains();
        if (config.analytics.enabled && command !== 'dev' && !hasObservableRuntimeRoute && !edgeProvider) {
          throw new AeoConfigError('astro-aeo: enabled analytics requires an observable on-demand route middleware or an explicitly declared static edge surface. Integration configuration does not install deployment handlers.');
        }
        assertInlineMarkdownRenderersSupported(config.markdown.renderers ?? [], {
          command,
          serverOutput,
          hasOnDemandPage: hasOnDemandProjectPage,
        });
        if (astroLifecycleCommand === 'dev' && !initialDynamicRoutesCaptured) {
          initialDynamicRoutes = currentDynamicRoutes;
          initialDynamicRoutesCaptured = true;
        }
        if (astroLifecycleCommand === 'dev' && config.pages.catalogs.length === 0) {
          // Both conditions can hold at once, and they describe different gaps,
          // so neither message shadows the other.
          if (
            hasOnDemandDynamicProjectPage &&
            config.pages.devDynamicDiscovery !== 'hot' &&
            !developmentOnDemandWarningEmitted
          ) {
            developmentOnDemandWarningEmitted = true;
            integrationLogger?.warn(
              'astro-aeo: on-demand dynamic page routes require pages.catalogs for development corpus enumeration.',
            );
          }
          if (
            config.pages.devDynamicDiscovery === false &&
            hasDynamicProjectPage &&
            !developmentDiscoveryWarningEmitted
          ) {
            developmentDiscoveryWarningEmitted = true;
            integrationLogger?.warn(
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
        const corpusOwnedByRuntime = runtimeOwnsCorpus(hasOnDemandProjectPage, localeSnapshot);
        /** @type {import('./index.js').Diagnostic[]} */
        const routeDiagnostics = [];
        if (
          corpusOwnedByRuntime &&
          hasDynamicProjectPage &&
          config.pages.catalogs.length === 0
        ) {
          routeDiagnostics.push({
            version: 1,
            code: 'dynamic-routes-unindexed',
            severity: 'warning',
            message:
              'Request-time middleware owns the corpus for this build, so dynamic page routes cannot be enumerated without a pages.catalogs module.',
          });
          integrationLogger?.warn(
            'astro-aeo: this build renders a page on demand, so request-time middleware owns the corpus. Dynamic page routes need pages.catalogs to appear in llms.txt and llms-full.txt.',
          );
        }
        if (hasPrerenderedCustom404 && config.markdown.negotiation !== 'off') {
          routeDiagnostics.push({
            version: 1,
            code: 'prerendered-custom-404-negotiation',
            severity: 'warning',
            pathname: '/404',
            message:
              'A prerendered custom 404 cannot inspect Accept headers; direct .md requests remain available.',
          });
          integrationLogger?.warn(
            'astro-aeo: the custom /404 route is prerendered and cannot negotiate Markdown. Keep direct .md companions, or render the 404 on demand.',
          );
        }
        const diagnostics = [
          ...catalogDiagnostics,
          ...rendererDiagnostics,
          ...buildDiagnostics,
          ...routeDiagnostics,
        ];
        activeDiagnostics = diagnostics;
        runtimeCanonicalUrls.clear();
        if (siteUrl) {
          for (const pathname of runtimePagePaths) {
            try {
              runtimeCanonicalUrls.add(absoluteUrl(siteUrl, base, pathname, trailingSlash));
            } catch {
              // Skip paths that cannot form a canonical absolute URL.
            }
          }
          for (const page of options.pages ?? []) {
            const pathname = typeof page?.pathname === 'string' ? page.pathname : null;
            if (!pathname) continue;
            try {
              runtimeCanonicalUrls.add(absoluteUrl(siteUrl, base, pathname, trailingSlash));
            } catch {
              // Skip paths that cannot form a canonical absolute URL.
            }
          }
        }
        artifactWriter = await onBuildDone(config, /** @type {any} */ (options), {
          siteUrl,
          base,
          trailingSlash,
          buildFormat,
          projectRoot,
          routeEntrypoints,
          routePatterns: pageRoutePatterns,
          resolvedRoutePaths,
          resolvedRouteMatchers,
          publicDir,
          diagnostics,
          runtimeCorpora: corpusOwnedByRuntime,
          onDemandPages: hasOnDemandProjectPage,
          catalogModules,
          markdownRenderers,
          corpusTokenizer: corpusTokenizer?.implementation,
          pluginDispatcher,
          i18n: localeSnapshot,
          edgeProvider,
          adapterName,
          serverOutput,
        });
      },
    },
  };
  Object.defineProperty(integration, INDEXNOW_PREPARE_PROVIDER, {
    enumerable: false,
    value: ({ root, astroConfig }) => {
      const resolved = resolveConfig(userConfig);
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
