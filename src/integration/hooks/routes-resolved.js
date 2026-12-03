// @ts-check
import { AeoConfigError } from '../../shared/errors.js';
import { assertInlineMarkdownRenderersSupported } from '../../renderers/build/preload-renderers.js';
import { isRuntimeFallbackEntrypoint } from '../fallback-routes.js';
import { canonicalRuntimePath, normalize } from '../route-paths.js';
import { warnMissingAllowedDomains } from './config-done.js';

/** @typedef {import('../state.js').IntegrationState} IntegrationState */

/**
 * The `astro:routes:resolved` hook of `aeo()`. Synchronous: it throws synchronously.
 * @param {IntegrationState} state
 * @param {{ routes: Array<Record<string, unknown>> }} args Astro's resolved routes, read field by
 *   field because their shape differs across supported Astro versions.
 */
export function onRoutesResolved(state, { routes }) {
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
      state.routeEntrypoints.set(/** @type {string} */ (normalizedPathname), entrypoint);
    }
    if (ownedRoute && runtimePathname) state.runtimeProjectPaths.add(runtimePathname);
    const pattern = /** @type {RegExp | undefined} */ (
      route.patternRegex ?? (route.pattern instanceof RegExp ? route.pattern : undefined)
    );
    const routePattern = /** @type {string | undefined} */ (
      typeof route.pattern === 'string' ? route.pattern : route.route
    );
    const relativePattern =
      routePattern && state.base && routePattern.startsWith(`${state.base}/`)
        ? routePattern.slice(state.base.length)
        : routePattern;
    const contentRoute =
      projectRoute ||
      (origin === 'external' &&
        state.declaredContentRoutes.has(/** @type {string} */ (relativePattern)));
    if (
      contentRoute &&
      type === 'page' &&
      pattern instanceof RegExp &&
      typeof routePattern === 'string'
    ) {
      state.pageRoutePatterns.push({ pattern, routePattern });
    }
    const prerendered = /** @type {boolean | undefined} */ (route.isPrerendered ?? route.prerender);
    if (ownedRoute && (type === 'page' || type === 'endpoint') && prerendered === false)
      state.hasObservableRuntimeRoute = true;
    const ownsExtensionPath =
      ownedRoute &&
      !normalizedPathname &&
      pattern instanceof RegExp &&
      // The dots of a rest parameter are not a file extension: `/[...slug]` is a
      // generic page like `/[slug]`, while `/[...slug].json` does claim one.
      (type !== 'page' ||
        Boolean(
          routePattern && /\.[^/]+$/.test(routePattern.replace(/\[\.\.\.[^\]]*\]/g, '[rest]')),
        ));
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
          segments: route.segments.map((segment) =>
            Array.isArray(segment)
              ? segment.map((part) => ({
                  content: typeof part?.content === 'string' ? part.content : '',
                  dynamic: part?.dynamic === true,
                  spread: part?.spread === true,
                }))
              : [],
          ),
        });
      }
    }
    if (projectRoute && normalizedPathname === '/404' && prerendered === true) {
      state.hasPrerenderedCustom404 = true;
    }
  }
  warnMissingAllowedDomains(state);
  if (
    state.config.analytics.enabled &&
    state.command !== 'dev' &&
    !state.hasObservableRuntimeRoute &&
    !state.edgeProvider
  ) {
    throw new AeoConfigError(
      'astro-aeo: enabled analytics requires an observable on-demand route middleware or an explicitly declared static edge surface. Integration configuration does not install deployment handlers.',
    );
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
}
