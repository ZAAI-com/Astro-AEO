// @ts-check
import { onBuildDone } from '../build-done.js';
import { absoluteUrl } from '../../page/page-model.js';
import { runtimeOwnsCorpus } from '../runtime-snapshot.js';

/** @typedef {import('../state.js').IntegrationState} IntegrationState */

/**
 * The `astro:build:done` hook of `aeo()`.
 * @param {IntegrationState} state
 * @param {import('astro').HookParameters<'astro:build:done'>} options
 */
export async function onAstroBuildDone(state, options) {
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
  const corpusOwnedByRuntime = runtimeOwnsCorpus(
    state.hasOnDemandProjectPage,
    state.localeSnapshot,
  );
  /** @type {import('../../index.js').Diagnostic[]} */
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
        state.runtimeCanonicalUrls.add(
          absoluteUrl(state.siteUrl, state.base, pathname, state.trailingSlash),
        );
      } catch {
        // Skip paths that cannot form a canonical absolute URL.
      }
    }
    for (const page of options.pages ?? []) {
      const pathname = typeof page?.pathname === 'string' ? page.pathname : null;
      if (!pathname) continue;
      try {
        state.runtimeCanonicalUrls.add(
          absoluteUrl(state.siteUrl, state.base, pathname, state.trailingSlash),
        );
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
}
