// @ts-check
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { resolveConfig } from '../../config/config.js';
import { preloadCatalogModules } from '../../page/build/catalogs.js';
import {
  assertInlineMarkdownRenderersSupported,
  preloadMarkdownRenderers,
} from '../../renderers/build/preload-renderers.js';
import { corpusRoutePatterns } from '../../corpus/corpus-topology.js';
import { allowedDomainsWarning, hostnamesMissingFromAllowedDomains } from '../allowed-domains.js';
import { createLocaleSnapshot } from '../../shared/locale.js';
import { preloadCorpusTokenizer } from '../../corpus/build/preload-tokenizer.js';
import { preloadAnalytics } from '../../analytics/build/analytics-plugin.js';
import { runtimeOwnsCorpus } from '../runtime-snapshot.js';
import { publicRuntimePathnames } from '../route-paths.js';

/** @typedef {import('../state.js').IntegrationState} IntegrationState */

/**
 * The Node adapter allowedDomains check. Route facts may arrive before or after
 * `astro:config:done`, so both hooks run it; the latch keeps it to one warning.
 * @param {IntegrationState} state
 */
export function warnMissingAllowedDomains(state) {
  if (state.allowedDomainsWarned || !state.allowedDomainsCheck?.enabled) return;
  if (corpusRoutePatterns(state.config).length === 0) return;
  if (!runtimeOwnsCorpus(state.hasOnDemandProjectPage, state.localeSnapshot)) return;
  const missing = hostnamesMissingFromAllowedDomains(
    [state.siteUrl, ...(state.localeSnapshot?.origins ?? [])],
    state.allowedDomainsCheck.security?.allowedDomains,
  );
  if (missing.length === 0) return;
  state.allowedDomainsWarned = true;
  state.allowedDomainsCheck.logger.warn(
    allowedDomainsWarning(
      missing,
      Array.isArray(state.allowedDomainsCheck.security?.allowedDomains) &&
        state.allowedDomainsCheck.security.allowedDomains.length > 0,
    ),
  );
}

/**
 * The `astro:config:done` hook of `aeo()`.
 * @param {IntegrationState} state
 * @param {import('astro').HookParameters<'astro:config:done'>} args
 */
export async function onConfigDone(
  state,
  { config: astroConfig, logger, injectTypes, buildOutput },
) {
  state.config = state.config ?? resolveConfig(state.userConfig, logger);
  state.siteUrl = astroConfig.site ? astroConfig.site.toString().replace(/\/$/, '') : '';
  state.base = astroConfig.base && astroConfig.base !== '/' ? astroConfig.base : '';
  state.trailingSlash = astroConfig.trailingSlash ?? 'ignore';
  state.buildFormat = astroConfig.build?.format === 'file' ? 'file' : 'directory';
  state.localeSnapshot = createLocaleSnapshot(astroConfig.i18n, state.siteUrl);
  state.serverOutput =
    buildOutput === 'server' || astroConfig.output === 'server' || state.adapterFallbacks;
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
    enabled:
      state.command === 'build' && state.adapterName === '@astrojs/node' && Boolean(state.siteUrl),
    security: astroConfig.security,
    logger,
  };
  warnMissingAllowedDomains(state);
  state.sitemapState.siteUrl = state.siteUrl;
  state.sitemapState.base = state.base;
}
