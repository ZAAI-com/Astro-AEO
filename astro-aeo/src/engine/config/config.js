// @ts-check
// Configuration resolution: `resolveConfig`, the defaults and the table of known keys for
// unknown-key warnings. The section validators live in sibling files.
import { deepMerge, isPlainObject } from '../../base/shared/object-path.js';
import { assertNoRemovedKeys } from './config-removed.js';
import { AeoConfigError } from '../../base/shared/errors.js';
import { resolveSitemapPolicy } from '../../discovery/sitemap/build/sitemap-plan.js';
import { isPlainFilename } from '../../discovery/sitemap/sitemap-alias-name.js';
import { assertExactPathname } from '../../base/output/artifact-path.js';
import { resolveAnalytics, resolveCacheControl, resolveCorpusRag, resolveCorpusVersions, validateScalarOptions } from './config-features.js';
import { resolveProfileOrigins } from './config-profile.js';
import { cloneConfigJson, resolveBoolean } from './primitives.js';
import { resolveRuntimeMaxPages, validateCorpusChunkOptions, validateCorpusCompressionOptions, validateCorpusManifestOptions, validateCorpusSmallOptions, validateCorpusTokenizer, validateSectionMatches } from './validate-corpus.js';
import { validateCacheOptions, validateI18nOptions, validateIndexNowOptions, validateRobotsOptions } from './validate-discovery.js';
import { resolveDevDynamicDiscovery, validateCatalogs, validateExtractionSelectors, validateMetadataDefaults, validatePlugins, validateRenderers, validateReplacementPaths, validateSchemaOptions, validateValidationOptions } from './validate-options.js';

/** @type {import('../../entries/index.js').SectionRule[]} */
export const DEFAULT_SECTIONS = [{ title: 'Home', match: '/' }];

/**
 * @param {import('../../entries/index.js').AstroAeoConfig} [rawConfig]
 * @param {{ warn: (m: string) => void }} [logger]
 * @returns {import('../../entries/index.js').ResolvedAstroAeoConfig}
 */
export function resolveConfig(rawConfig = {}, logger) {
  assertNoRemovedKeys(/** @type {Record<string, any>} */ (rawConfig));
  warnUnknownKeys(/** @type {Record<string, unknown>} */ (rawConfig), CONFIG_SHAPE, logger);

  // A copy with `undefined` keys dropped at every depth, so an explicit
  // `undefined` falls through to the default exactly as an absent key does, and
  // with `null` sections dropped, so a `null` section resolves like an omitted one.
  const userConfig = /** @type {import('../../entries/index.js').AstroAeoConfig} */ (dropNullSections(deepMerge({}, /** @type {Record<string, any>} */ (rawConfig)), CONFIG_SHAPE));
  validateScalarOptions(userConfig);
  validateExtractionSelectors(userConfig.markdown?.extraction);
  validateCatalogs(userConfig.pages?.catalogs);
  const renderers = validateRenderers(userConfig.markdown?.renderers);
  const replacementPaths = validateReplacementPaths(userConfig.artifacts?.replace);
  const metadataDefaults = validateMetadataDefaults(userConfig.metadata?.defaults);
  const schema = validateSchemaOptions(userConfig.schema);
  // The request handler never serves a path ending in `.gz`, and the file written there
  // holds plain JSON-LD or XML, so such a path builds but cannot work as intended.
  if (schema.corpus.enabled) {
    for (const key of /** @type {const} */ (['graphPath', 'mapPath'])) {
      if (schema.corpus[key].endsWith('.gz')) logger?.warn(`astro-aeo: config key "schema.corpus.${key}" ends in .gz (the file is not compressed, and Astro-AEO does not serve it at request time)`);
    }
  }
  const validation = validateValidationOptions(userConfig.validation);
  const plugins = validatePlugins(userConfig.plugins);
  const i18n = validateI18nOptions(userConfig.i18n);
  const cache = validateCacheOptions(userConfig.cache);
  if (userConfig.site?.organization !== undefined && !isPlainObject(userConfig.site.organization)) {
    throw new AeoConfigError('astro-aeo: site.organization must be a Schema.org entity or ID reference object.');
  }
  const organization = userConfig.site?.organization === undefined ? undefined : /** @type {import('../../entries/schema.js').SchemaEntity | import('../../entries/schema.js').EntityReference} */ (cloneConfigJson(userConfig.site.organization, 'site.organization'));

  const markdown = userConfig.markdown ?? {};
  const extraction = markdown.extraction ?? {};
  const corpusIndex = userConfig.corpus?.index ?? {};
  validateSectionMatches(corpusIndex.sections);
  const corpusFull = userConfig.corpus?.full ?? {};
  const corpusSmall = validateCorpusSmallOptions(userConfig.corpus?.small);
  const corpusChunks = validateCorpusChunkOptions(userConfig.corpus?.chunks);
  const corpusManifest = validateCorpusManifestOptions(userConfig.corpus?.manifest);
  const corpusTokenizer = validateCorpusTokenizer(userConfig.corpus?.tokenizer);
  const corpusCompression = validateCorpusCompressionOptions(userConfig.corpus?.compression);
  const corpusUrlMap = userConfig.corpus?.urlMap ?? {};
  const corpusRuntime = userConfig.corpus?.runtime ?? {};
  const corpusRag = resolveCorpusRag(userConfig.corpus?.rag);
  const robots = validateRobotsOptions(userConfig.discovery?.robots);
  const indexNow = validateIndexNowOptions(userConfig.discovery?.indexNow, logger);
  const sitemap = userConfig.discovery?.sitemap ?? {};
  const alias = sitemap.alias ?? {};
  const profile = userConfig.site?.profile ?? {};
  const pages = userConfig.pages ?? {};
  const devDynamicDiscovery = resolveDevDynamicDiscovery(pages.devDynamicDiscovery);

  // Forwarded to `@astrojs/sitemap`: a value that is not a plain object is warned about
  // (`DEFAULTED_SECTIONS`) and means the defaults, like a section.
  const sitemapOptions = isPlainObject(sitemap.options) ? sitemap.options : {};
  const sitemapFilenameBase = sitemapOptions.filenameBase ?? 'sitemap';
  const sitemapMode = sitemap.mode ?? 'auto';
  const sitemapPolicy = sitemapMode === 'disabled' ? 'never' : resolveSitemapPolicy(robots.includeSitemap);
  // The alias writer refuses a name that is not a bare filename, but warns only in a build
  // that produced a valid sitemap source, so the resolver says it up front.
  if (sitemapMode !== 'disabled' && alias.enabled !== false && alias.outputFilename !== undefined && alias.outputFilename !== null && !isPlainFilename(alias.outputFilename)) {
    logger?.warn(`astro-aeo: config key "discovery.sitemap.alias.outputFilename" is not a bare filename (the sitemap alias will not be written)`);
  }
  const indexEnabled = resolveBoolean(corpusIndex.enabled, 'corpus.index.enabled', true);
  const fullEnabled = resolveBoolean(corpusFull.enabled, 'corpus.full.enabled', true);
  if (corpusManifest.enabled && !indexEnabled && !fullEnabled && !corpusSmall.enabled && !corpusChunks.enabled && !(corpusRag.enabled && corpusRag.publish)) {
    throw new AeoConfigError('astro-aeo: corpus.manifest.enabled requires at least one enabled corpus index, full, small, chunks, or public RAG artifact.');
  }

  return {
    site: {
      name: userConfig.site?.name ?? '',
      description: userConfig.site?.description ?? '',
      defaultLocale: userConfig.site?.defaultLocale ?? undefined,
      organization,
      profile: {
        enabled: profile.enabled ?? false,
        name: profile.name ?? '',
        description: profile.description ?? '',
        website: profile.website ?? '',
        email: profile.email ?? '',
        logo: profile.logo ?? '',
        sameAs: profile.sameAs ?? [],
        entityType: profile.entityType ?? 'Organization',
        origins: resolveProfileOrigins(profile.origins),
      },
    },
    pages: {
      include: pages.include ?? ['**'],
      exclude: pages.exclude ?? [],
      respectNoindex: pages.respectNoindex ?? true,
      stripTitleSuffix: pages.stripTitleSuffix ?? false,
      devDynamicDiscovery,
      catalogs: pages.catalogs ?? [],
    },
    markdown: {
      enabled: markdown.enabled ?? true,
      strategy: markdown.strategy ?? 'auto',
      renderers,
      alternateLink: markdown.alternateLink ?? 'auto',
      includeLastModified: markdown.includeLastModified ?? true,
      frontmatter: markdown.frontmatter ?? false,
      negotiation: markdown.negotiation ?? 'off',
      cacheControl: resolveCacheControl(markdown.cacheControl),
      extraction: {
        selectors: extraction.selectors ?? ['article', 'main'],
        removeSelectors: extraction.removeSelectors ?? ['nav', 'footer'],
        keepSelectors: extraction.keepSelectors ?? [],
      },
    },
    artifacts: { replace: replacementPaths },
    metadata: {
      fillMissing: userConfig.metadata?.fillMissing ?? false,
      defaults: metadataDefaults,
    },
    schema,
    validation,
    plugins,
    i18n,
    cache,
    analytics: resolveAnalytics(userConfig.analytics, logger),
    corpus: {
      versions: resolveCorpusVersions(userConfig.corpus?.versions),
      rag: corpusRag,
      index: {
        enabled: indexEnabled,
        sections: corpusIndex.sections ?? DEFAULT_SECTIONS,
        defaultSection: corpusIndex.defaultSection ?? 'Pages',
        includeDescriptions: corpusIndex.includeDescriptions ?? true,
        showLastModified: corpusIndex.showLastModified ?? false,
        includeHtmlOnly: corpusIndex.includeHtmlOnly ?? false,
      },
      full: {
        enabled: fullEnabled,
        mode: corpusFull.mode ?? 'all',
      },
      small: corpusSmall,
      chunks: corpusChunks,
      manifest: corpusManifest,
      tokenizer: corpusTokenizer,
      compression: corpusCompression,
      urlMap: {
        enabled: corpusUrlMap.enabled ?? false,
        outputFilepath: corpusUrlMap.outputFilepath ?? 'docs/Url-Map.md',
      },
      runtime: {
        maxPages: resolveRuntimeMaxPages(corpusRuntime.maxPages),
      },
    },
    discovery: {
      sitemap: {
        mode: sitemapMode,
        options: sitemapOptions,
        alias: {
          enabled: alias.enabled ?? true,
          sourceFilename: alias.sourceFilename ?? `${sitemapFilenameBase}-index.xml`,
          outputFilename: alias.outputFilename ?? 'sitemap.xml',
        },
      },
      robots: {
        enabled: robots.enabled,
        policy: robots.policy,
        universalAllow: robots.universalAllow,
        allow: robots.allow,
        disallow: robots.disallow,
        sitemapPolicy,
        includeSitemap: sitemapPolicy !== 'never',
        sitemapPath: robots.sitemapPath ?? `/${sitemapFilenameBase}-index.xml`,
        includeLlmsTxt: robots.includeLlmsTxt,
        extraLines: robots.extraLines,
        ...(robots.contentSignals === undefined ? {} : { contentSignals: robots.contentSignals }),
      },
      indexNow,
    },
  };
}

const PASSTHROUGH = Symbol('astro-aeo.passthrough');

/**
 * @type {Record<string, any>}
 */
export const CONFIG_SHAPE = {
  pages: {
    include: null,
    exclude: null,
    respectNoindex: null,
    stripTitleSuffix: null,
    devDynamicDiscovery: null,
    catalogs: null,
  },
  markdown: {
    enabled: null,
    strategy: null,
    renderers: null,
    alternateLink: null,
    includeLastModified: null,
    frontmatter: null,
    negotiation: null,
    cacheControl: null,
    extraction: { selectors: null, removeSelectors: null, keepSelectors: null },
  },
  corpus: {
    versions: { current: null, order: null },
    rag: { enabled: null, maxTokens: null, publish: null },
    index: { enabled: null, sections: null, defaultSection: null, includeDescriptions: null, showLastModified: null, includeHtmlOnly: null },
    full: { enabled: null, mode: null },
    small: { enabled: null, maxTokens: null },
    chunks: { enabled: null, maxTokensPerFile: null, by: null },
    manifest: { enabled: null },
    tokenizer: { module: null, options: PASSTHROUGH },
    compression: { gzip: null },
    urlMap: { enabled: null, outputFilepath: null },
    runtime: { maxPages: null },
  },
  i18n: { indexes: null, unresolvedLanguage: null },
  cache: { enabled: null },
  analytics: {
    enabled: null,
    scope: null,
    sampleRate: null,
    strict: null,
    adapter: { type: null, path: null, url: null, endpoint: null, headers: PASSTHROUGH, module: null, options: PASSTHROUGH },
    privacy: { ip: null, query: null, referrer: null },
  },
  site: {
    name: null,
    description: null,
    defaultLocale: null,
    organization: PASSTHROUGH,
    profile: { enabled: null, name: null, description: null, website: null, email: null, logo: null, sameAs: null, entityType: null, origins: PASSTHROUGH },
  },
  artifacts: { replace: null },
  metadata: { fillMissing: null, defaults: PASSTHROUGH },
  schema: {
    autoInject: null,
    infer: null,
    strictReferences: null,
    corpus: { enabled: null, graphPath: null, mapPath: null },
  },
  validation: { onBuild: null, failOn: null },
  plugins: null,
  discovery: {
    sitemap: {
      mode: null,
      options: PASSTHROUGH,
      alias: { enabled: null, sourceFilename: null, outputFilename: null },
    },
    robots: {
      enabled: null,
      policy: null,
      universalAllow: null,
      allow: null,
      disallow: null,
      includeSitemap: null,
      sitemapPath: null,
      includeLlmsTxt: null,
      extraLines: null,
      contentSignals: { search: null, aiInput: null, aiTrain: null },
    },
    indexNow: {
      enabled: null,
      submit: null,
      state: null,
      strict: null,
      key: { source: null, name: null, path: null },
      keyLocation: null,
      origins: null,
    },
  },
};

/**
 * Sections whose value, when it is not an object, means their defaults:
 * `resolveConfig` reads them with `?? {}`, and the validators of `schema` and
 * `validation` read any value that is not an object as an omitted section.
 * `discovery.sitemap.options`, a passthrough, resolves to `{}` the same way.
 * `warnUnknownKeys` warns about such a value unless it is `null`, which
 * `dropNullSections` turns into an omitted section for every section. The
 * other object sections reject a value that is not an object.
 */
const DEFAULTED_SECTIONS = new Set([
  'pages',
  'markdown',
  'markdown.extraction',
  'corpus',
  'corpus.index',
  'corpus.full',
  'corpus.urlMap',
  'corpus.runtime',
  'site',
  'site.profile',
  'artifacts',
  'metadata',
  'schema',
  'schema.corpus',
  'validation',
  'discovery',
  'discovery.sitemap',
  'discovery.sitemap.alias',
  'discovery.sitemap.options',
]);

/**
 * A copy of `value` without the keys whose `CONFIG_SHAPE` entry is a section (an
 * object, not a leaf and not `PASSTHROUGH`) and whose value is `null`, at every
 * depth, so a `null` section resolves exactly like an omitted one. Leaves and
 * passthrough values keep their own validation, `null` included.
 *
 * @param {Record<string, any>} value
 * @param {Record<string, any>} shape
 * @returns {Record<string, any>}
 */
function dropNullSections(value, shape) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const key of Object.keys(value)) {
    const child = Object.hasOwn(shape, key) ? shape[key] : undefined;
    const section = typeof child === 'object' && child !== null;
    if (section && value[key] === null) continue;
    const next = section && isPlainObject(value[key]) ? dropNullSections(value[key], child) : value[key];
    // A data property, so a `__proto__` key stays an ordinary key.
    Object.defineProperty(out, key, { value: next, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/**
 * @param {Record<string, unknown>} value
 * @param {any} shape
 * @param {{ warn: (m: string) => void } | undefined} logger
 * @param {string} [path]
 */
function warnUnknownKeys(value, shape, logger, path = '') {
  if (!logger || shape === PASSTHROUGH) return;
  for (const key of Object.keys(value)) {
    // An explicit `undefined` is dropped before resolution, exactly like an
    // omitted key, so it is never reported as unknown either.
    if (value[key] === undefined) continue;
    const child = shape[key];
    const dotted = path ? `${path}.${key}` : key;
    if (child === undefined) {
      logger.warn(`astro-aeo: unknown config key "${dotted}" (ignored)`);
      continue;
    }
    const nested = value[key];
    if (child === null) continue;
    if (!isPlainObject(nested)) {
      // `null` means the defaults, like an omitted section, so only other values warn.
      if (nested !== null && DEFAULTED_SECTIONS.has(dotted)) logger.warn(`astro-aeo: config key "${dotted}" is not an object (ignored, defaults apply)`);
      continue;
    }
    warnUnknownKeys(nested, child, logger, dotted);
  }
}

export { assertExactPathname };
export { resolveSiteMeta } from '../../content/page/site-meta.js';
