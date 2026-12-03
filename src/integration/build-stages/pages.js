// @ts-check
import { normalizeVersionPages } from '../../corpus/versions/version-pages.js';
import { collectPages } from '../../page/build/collect.js';
import { mergeCatalogPages } from '../../page/build/catalogs.js';
import {
  createLocaleSnapshot,
  normalizePageAlternates,
  resolvePageLocale,
} from '../../shared/locale.js';
import { routePatternFor } from '../../page/route-facts.js';
import {
  isExtractionEnvelope,
  isPageDescriptor,
  isPageMetadata,
  isPageRecord,
} from '../../plugins/plugin-validation.js';

/** @typedef {import('./context.js').BuildContext} BuildContext */
/** @typedef {Awaited<ReturnType<typeof collectPages>>} BuildPages */

/**
 * Merge Astro's concrete pages with the catalog descriptors and run
 * `page:discovered`. `markerDescriptors` is taken before that stage on purpose.
 * @param {BuildContext} ctx
 * @param {{ pathname: string }[]} rawPages
 * @param {Parameters<typeof mergeCatalogPages>[1]} catalogPages
 */
export async function discoverPageDescriptors(ctx, rawPages, catalogPages) {
  const { env } = ctx;
  let pageDescriptors = mergeCatalogPages(
    rawPages.map((page) => ({
      ...page,
      routePattern:
        routePatternFor(page.pathname, env.routePatterns) ??
        routePatternFor(
          `${env.base.replace(/\/$/, '')}/${page.pathname.replace(/^\//, '')}`,
          env.routePatterns,
        ),
    })),
    catalogPages,
  );
  // Marker removal covers every concrete page Astro reported, including a page
  // a discovered hook later isolates before collection. The marker payload is
  // private transport and must never depend on lifecycle eligibility.
  const markerDescriptors = [...pageDescriptors];
  if (env.pluginDispatcher) {
    const discovered = [];
    for (const descriptor of pageDescriptors) {
      const result = await ctx.runStage('page:discovered', descriptor, {
        pathname: descriptor.pathname,
        mode: 'build',
        validate: (value) => isPageDescriptor(value) && value.pathname === descriptor.pathname,
      });
      ctx.diagnostics.push(...result.diagnostics);
      if (!result.isolated) discovered.push(result.value);
    }
    pageDescriptors = discovered;
  }
  return { pageDescriptors, markerDescriptors };
}

/**
 * Collect the built pages, assign initial versions, and run the `page:extract`,
 * `page:transform` and `page:metadata` stages. Returns a new array.
 * @param {BuildContext} ctx
 * @param {Parameters<typeof collectPages>[0]} pageDescriptors
 */
export async function collectAndRunPageStages(ctx, pageDescriptors) {
  const { config, env, dir, logger, processingCache } = ctx;
  let pages = await collectPages(pageDescriptors, config, {
    distDir: dir,
    siteUrl: env.siteUrl,
    base: env.base,
    trailingSlash: env.trailingSlash,
    buildFormat: env.buildFormat,
    projectRoot: env.projectRoot,
    routeEntrypoints: env.routeEntrypoints,
    logger,
    diagnostics: ctx.diagnostics,
    renderers: env.markdownRenderers,
    cache: processingCache,
    observe: ctx.observe,
  });

  if (config.corpus.versions) {
    const initialVersions = normalizeVersionPages(
      pages.map((page) => {
        const localized = resolvePageLocale(
          page,
          env.i18n ?? createLocaleSnapshot(undefined, env.siteUrl),
          {
            unresolvedLanguage: config.i18n.unresolvedLanguage,
            siteDefaultLocale: config.site.defaultLocale,
          },
        ).page;
        return localized;
      }),
      config.corpus.versions,
      { base: env.base, i18n: env.i18n },
    );
    ctx.diagnostics.push(...initialVersions.diagnostics);
    pages = initialVersions.pages;
  }

  if (env.pluginDispatcher) {
    const processed = [];
    for (const original of pages) {
      const extracted = await ctx.runStage(
        'page:extract',
        {
          representations: original.representations,
          extraction: original.extraction ?? null,
          source: original.source,
        },
        {
          pathname: original.pathname,
          mode: 'build',
          validate: isExtractionEnvelope,
        },
      );
      ctx.diagnostics.push(...extracted.diagnostics);
      if (extracted.isolated) continue;
      let page = {
        ...original,
        ...('representations' in extracted.value
          ? { representations: extracted.value.representations }
          : {}),
        ...('extraction' in extracted.value
          ? { extraction: extracted.value.extraction ?? undefined }
          : {}),
        ...('source' in extracted.value ? { source: extracted.value.source ?? undefined } : {}),
      };
      page.markdown = page.representations.markdown ?? '';
      const {
        htmlPath: _htmlPath,
        mdPath: _mdPath,
        _generatedVersionAlternates: _generated,
        ...publicPage
      } = /** @type {typeof page & { _generatedVersionAlternates?: unknown }} */ (page);
      const transformed = await ctx.runStage('page:transform', publicPage, {
        pathname: page.pathname,
        mode: 'build',
        validate: (value) =>
          isPageRecord(value) && value.id === page.id && value.pathname === page.pathname,
      });
      ctx.diagnostics.push(...transformed.diagnostics);
      if (transformed.isolated) continue;
      page = {
        ...original,
        ...transformed.value,
        markdown: transformed.value.representations.markdown ?? '',
      };
      const metadata = await ctx.runStage('page:metadata', page.metadata, {
        pathname: page.pathname,
        mode: 'build',
        validate: isPageMetadata,
      });
      ctx.diagnostics.push(...metadata.diagnostics);
      if (metadata.isolated) continue;
      processed.push({
        ...page,
        metadata: metadata.value,
        title: metadata.value.title,
        description: metadata.value.description ?? '',
      });
    }
    pages = processed;
  }
  return pages;
}

/**
 * Resolve every page's locale, alternates and version, and exclude pages without
 * a concrete locale when locale indexes require one. Returns a new array.
 * @param {BuildContext} ctx
 * @param {BuildPages} pages
 */
export function localizeAndVersionPages(ctx, pages) {
  const { config, env } = ctx;
  let localizedPages = pages.map((page) => {
    const result = resolvePageLocale(
      page,
      env.i18n ?? {
        locales: [],
        origins: env.siteUrl ? [env.siteUrl] : [],
        ...(env.siteUrl ? { primaryOrigin: env.siteUrl } : {}),
        prefixDefaultLocale: false,
        manual: false,
      },
      {
        unresolvedLanguage: config.i18n?.unresolvedLanguage ?? 'default',
        siteDefaultLocale: config.site.defaultLocale,
      },
    );
    ctx.diagnostics.push(...result.diagnostics);
    return result.excluded ? { ...result.page, corpusExcluded: true } : result.page;
  });
  // Preserve the ordinary pre-i18n project shape when one rendered language
  // is present and catalog pages carry no language declaration. The sole
  // observed language is the deterministic project default for this build.
  if ((env.i18n?.locales.length ?? 0) === 0) {
    const concrete = [
      ...new Set(
        localizedPages.flatMap((page) =>
          !page.corpusExcluded && page.language && page.locale ? [page.language] : [],
        ),
      ),
    ];
    if (concrete.length === 1) {
      localizedPages = localizedPages.map((page) =>
        page.corpusExcluded || page.locale != null
          ? page
          : { ...page, locale: concrete[0], language: concrete[0] },
      );
    }
  }
  const alternates = normalizePageAlternates(localizedPages);
  ctx.diagnostics.push(...alternates.diagnostics);
  const versioned = normalizeVersionPages(alternates.pages, config.corpus.versions, {
    base: env.base,
    i18n: env.i18n,
  });
  ctx.diagnostics.push(...versioned.diagnostics);
  pages = versioned.pages;
  if (
    (config.i18n?.indexes === 'locale' || config.i18n?.indexes === 'both') &&
    pages.some((page) => !page.corpusExcluded && page.locale == null)
  ) {
    ctx.diagnostics.push({
      version: 1,
      code: 'corpus-locale-required',
      severity: 'error',
      message: `i18n.indexes "${config.i18n.indexes}" requires every corpus page to resolve to a concrete locale.`,
    });
    pages = pages.map((page) => (page.locale == null ? { ...page, corpusExcluded: true } : page));
  }
  return pages;
}
