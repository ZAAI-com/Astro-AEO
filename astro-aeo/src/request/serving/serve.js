// @ts-check
// Request-time serving. The code lives in `./serve/`, split by concern; this module keeps
// the public surface and the shared typedefs, and importers (and their module mocks) use it.

/**
 * @typedef {object} Runtime
 * @property {'dev'|'build'|'preview'} command
 * @property {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @property {{ siteUrl: string; stableSiteUrl?: string; base: string; trailingSlash: 'always'|'never'|'ignore'; i18n?: import('../../base/shared/locale.js').LocaleSnapshot }} site
 * @property {boolean} [sitemapAvailable]
 * @property {boolean} [buildOwnsCorpora]  The build emitted real corpus bytes for these paths.
 * @property {boolean} [buildGzipsCorpus]  The build wrote gzip siblings for its corpus artifacts.
 * @property {boolean} [dynamicPagesUnreachable]  Dynamic page routes exist that staticPaths cannot carry.
 * @property {string[]} staticPaths
 * @property {string[]} [projectPaths]
 * @property {RegExp[]} [projectPatterns]
 * @property {{ pattern: RegExp; routePattern: string }[]} [routePatterns]
 * @property {Record<string, { kind?: 'markdown'|'mdx'; body?: string; markdown?: string; path: string; hash?: string }>} standaloneSources
 */

/** @typedef {{ html: string | null; response: Response }} HtmlLoad */
/** @typedef {(pathname: string) => Promise<HtmlLoad | null>} HtmlFetcher */
/** @typedef {{ body: string | null; source: Response | null }} MarkdownResult */
/** @typedef {{ module: string; revalidate?: number | false; load: () => Promise<import('../../entries/page.js').PageCatalog> }} RuntimeCatalogLoader */
/** @typedef {{ listed: any[] | null; expiresAt: number }} RuntimeCatalogListing */
/** @typedef {import('../../content/renderers/runtime/load-renderers.js').RuntimeMarkdownRendererLoader} RuntimeMarkdownRendererLoader */
/** @typedef {import('../plugins/runtime/runtime-plugins.js').RuntimePluginLoader} RuntimePluginLoader */
/** @typedef {import('../../content/corpus/runtime/load-tokenizer.js').RuntimeCorpusTokenizerLoader} RuntimeCorpusTokenizerLoader */
/** @typedef {import('./dynamic-routes.js').RuntimeDynamicRouteSource} RuntimeDynamicRouteSource */
/** @typedef {{ pathname: string; publicPathname: string; descriptor?: import('../../entries/page.js').PageDescriptor }} RuntimePageTarget */

export {
  RuntimeCorpusLimitError,
  RuntimeCorpusCollectionError,
  RuntimeCorpusPlanError,
  RuntimeSchemaCorpusError,
  RuntimePageLifecycleError,
} from './serve/errors.js';
export { stripBase, runtimeArtifactOrigin, catalogRuntimePath } from './serve/site.js';
export {
  runtimeCatalogPagesFor,
  pendingRuntimeCatalogRefresh,
  cachedRuntimeCatalogPages,
} from './serve/catalogs.js';
export { buildRuntimePageInventory } from './serve/inventory.js';
export { pageFromHtml, enrichRuntimePageGraph } from './serve/page.js';
export { artifactFor, renderStandaloneArtifact } from './serve/standalone.js';
export { serveMarkdown } from './serve/markdown.js';
export {
  serveCorpusArtifact,
  serveLlmsIndex,
  serveSchemaCorpus,
  collectConcurrently,
} from './serve/corpus.js';
