// @ts-check
import { createLocaleSnapshot } from '../../base/shared/locale.js';

/**
 * Everything one `aeo()` instance remembers between Astro's hooks. One flat object,
 * created once per instance; each group below names the hook that writes it.
 *
 * Collections are cleared in place (`.clear()`, `.length = 0`), never replaced,
 * because the sitemap finalizer and the Vite plugin hold references to them.
 * `activeDiagnostics` is the exception: it is reassigned by design, so callbacks
 * always read it through the state object when they run.
 *
 * @typedef {object} IntegrationState
 *
 * Set by `aeo()` and never reset.
 * @property {import('../../entries/index.js').AstroAeoConfig} userConfig
 * @property {import('astro').AstroIntegration} integration The object `aeo()` returns:
 *   a WeakMap key for declared content routes and the carrier of the IndexNow provider.
 *
 * Set by `astro:config:setup`.
 * @property {ReturnType<typeof import('../config/config.js').resolveConfig>} config
 * @property {{ warn: (message: string) => void } | undefined} integrationLogger
 * @property {'dev'|'build'|'preview'} command
 * @property {'dev'|'build'|'preview'|'sync'} astroLifecycleCommand
 * @property {Awaited<ReturnType<typeof import('../../request/plugins/build/dispatcher.js').createPluginDispatcher>> | undefined} pluginDispatcher
 * @property {boolean} adapterFallbacks
 * @property {string | null} adapterName
 * @property {ReturnType<typeof import('../../request/edge/plugin.js').edgeProviderOf>} edgeProvider
 * @property {import('../../entries/analytics.js').AnalyticsSurface} observationSurface
 * @property {Set<string>} declaredContentRoutes
 * @property {{ expected: boolean; siteUrl: string; base: string }} sitemapState
 *   Shared by reference with the sitemap finalizer; `siteUrl` and `base` are filled
 *   by `astro:config:done`.
 *
 * Set by `astro:server:start`, cleared by `astro:config:setup`.
 * @property {{ origin: string; nonce: string } | null} devLoopback
 *
 * Set by `astro:config:done` (`projectRoot` also by setup).
 * @property {string} siteUrl
 * @property {string} base
 * @property {'always'|'never'|'ignore'} trailingSlash
 * @property {'directory'|'file'} buildFormat
 * @property {string} projectRoot
 * @property {string} pagesDir
 * @property {URL | undefined} publicDir
 * @property {ReturnType<typeof createLocaleSnapshot>} localeSnapshot
 * @property {boolean} serverOutput
 * @property {Set<string>} runtimePublicPaths
 * @property {import('../../content/page/build/catalogs.js').LoadedCatalogModule[]} catalogModules
 * @property {import('../../content/renderers/build/preload-renderers.js').LoadedMarkdownRenderer[]} markdownRenderers
 * @property {import('../../content/corpus/build/preload-tokenizer.js').LoadedCorpusTokenizer | undefined} corpusTokenizer
 * @property {{ specifier?: string; failed?: boolean }} analyticsModule
 * @property {import('../../entries/index.js').Diagnostic[]} catalogDiagnostics
 * @property {import('../../entries/index.js').Diagnostic[]} rendererDiagnostics
 * @property {{ enabled: boolean, security: any, logger: { warn(message: string): void } } | undefined} allowedDomainsCheck
 *
 * Rebuilt by every `astro:routes:resolved` call.
 * @property {Map<string, string>} routeEntrypoints
 * @property {{ pattern: RegExp; routePattern: string }[]} pageRoutePatterns
 * @property {Set<string>} resolvedRoutePaths
 * @property {{ pattern: RegExp; prerendered: boolean }[]} resolvedRouteMatchers
 * @property {Set<string>} runtimeProjectPaths
 * @property {RegExp[]} runtimeProjectPatterns
 * @property {Set<string>} runtimePagePaths
 * @property {boolean} hasOnDemandProjectPage
 * @property {boolean} hasObservableRuntimeRoute
 * @property {boolean} hasDynamicProjectPage
 * @property {boolean} hasOnDemandDynamicProjectPage
 * @property {boolean} hasPrerenderedCustom404
 * @property {{ entrypoint: string; pattern: string; params: string[]; segments: Array<Array<{ content: string; dynamic: boolean; spread: boolean }>> }[]} initialDynamicRoutes
 *   Frozen at the first development resolution.
 * @property {boolean} initialDynamicRoutesCaptured
 *
 * Set by `astro:build:done`, reset by `astro:routes:resolved`.
 * @property {import('../../entries/index.js').Diagnostic[]} activeDiagnostics
 *   Live diagnostics bag passed to the artifact writer and sitemap finalizer.
 * @property {Set<string>} runtimeCanonicalUrls
 *   Absolute canonical URLs accepted by sitemap validation for runtime pages.
 * @property {ReturnType<typeof import('../../base/output/build/artifacts.js').createArtifactWriter> | undefined} artifactWriter
 *
 * Warning latches. `allowedDomainsWarned` is never reset; the two development
 * latches are reset by `astro:config:setup`. They are two independent latches: one
 * shared flag let whichever message fired first suppress the other, so a project
 * with both an on-demand dynamic page and `devDynamicDiscovery: false` never heard
 * about the second problem.
 * @property {boolean} allowedDomainsWarned
 * @property {boolean} developmentOnDemandWarningEmitted
 * @property {boolean} developmentDiscoveryWarningEmitted
 */

/**
 * @param {import('../../entries/index.js').AstroAeoConfig} userConfig
 * @returns {IntegrationState}
 */
export function createIntegrationState(userConfig) {
  return {
    userConfig,
    integration: /** @type {any} */ (undefined),

    config: /** @type {any} */ (undefined),
    integrationLogger: undefined,
    command: 'build',
    astroLifecycleCommand: 'build',
    pluginDispatcher: undefined,
    adapterFallbacks: false,
    adapterName: null,
    edgeProvider: null,
    observationSurface: 'astro',
    declaredContentRoutes: new Set(),
    sitemapState: {
      expected: false,
      siteUrl: '',
      base: '',
    },

    devLoopback: null,

    siteUrl: '',
    base: '',
    trailingSlash: 'ignore',
    buildFormat: 'directory',
    projectRoot: '',
    pagesDir: '',
    publicDir: undefined,
    localeSnapshot: createLocaleSnapshot(undefined),
    serverOutput: false,
    runtimePublicPaths: new Set(),
    catalogModules: [],
    markdownRenderers: [],
    corpusTokenizer: undefined,
    analyticsModule: {},
    catalogDiagnostics: [],
    rendererDiagnostics: [],
    allowedDomainsCheck: undefined,

    routeEntrypoints: new Map(),
    pageRoutePatterns: [],
    resolvedRoutePaths: new Set(),
    resolvedRouteMatchers: [],
    runtimeProjectPaths: new Set(),
    runtimeProjectPatterns: [],
    runtimePagePaths: new Set(),
    hasOnDemandProjectPage: false,
    hasObservableRuntimeRoute: false,
    hasDynamicProjectPage: false,
    hasOnDemandDynamicProjectPage: false,
    hasPrerenderedCustom404: false,
    initialDynamicRoutes: [],
    initialDynamicRoutesCaptured: false,

    activeDiagnostics: [],
    runtimeCanonicalUrls: new Set(),
    artifactWriter: undefined,

    allowedDomainsWarned: false,
    developmentOnDemandWarningEmitted: false,
    developmentDiscoveryWarningEmitted: false,
  };
}
