// @ts-check
import {
  importCatalogModule,
  loadCatalogPages,
  resolveCatalogSpecifier,
} from '../../page/build/catalogs.js';
import { normalizeOrigin } from '../../shared/locale.js';
import { isOwnedArtifactPath } from '../../serving/owned-artifacts.js';

/** @typedef {import('./context.js').BuildContext} BuildContext */

/**
 * Load the configured catalogs and keep the descriptors this build may publish.
 * Every exclusion appends a warning to the shared diagnostics array.
 * @param {BuildContext} ctx
 */
export async function loadBuildCatalogPages(ctx) {
  const { config, env, logger } = ctx;
  // Astro includes concrete prerendered `getStaticPaths()` results in this build
  // page list. Catalogs add request-time or external inventory and may enrich a
  // matching concrete descriptor with exact source and metadata.
  const catalogModules = env.catalogModules;
  const buildCatalogs = catalogModules
    ? catalogModules.map(({ module }) => ({ module }))
    : config.pages.catalogs;
  const loadedCatalogs = buildCatalogs.length
    ? await loadCatalogPages(
        buildCatalogs,
        (/** @type {string} */ module) => {
          const preloaded = catalogModules?.find((candidate) => candidate.module === module);
          return preloaded
            ? Promise.resolve(preloaded.namespace)
            : importCatalogModule(resolveCatalogSpecifier(module, env.projectRoot));
        },
        logger,
        {
          command: 'build',
          siteUrl: env.siteUrl,
          base: env.base,
          trailingSlash: env.trailingSlash,
        },
        ctx.diagnostics,
      )
    : { pages: [], inventoryComplete: true };
  const loadedCatalogPages = loadedCatalogs.pages;
  // A descriptor may name any host Astro is configured for, but only those. An
  // unconfigured origin would otherwise reach the corpus planner and invent a
  // locale family for a host this project does not publish.
  const configuredOrigins = new Set([
    ...(env.i18n?.origins ?? []),
    // An origin named only for IndexNow is still one this project publishes. Dropping
    // its pages here while keeping its acknowledgments would read as a mass removal.
    ...config.discovery.indexNow.origins.map((item) => item.origin),
    ...(normalizeOrigin(env.siteUrl) ? [/** @type {string} */ (normalizeOrigin(env.siteUrl))] : []),
  ]);
  const catalogPages = loadedCatalogPages.filter((page) => {
    if (isOwnedArtifactPath(page.pathname, config)) {
      ctx.diagnostics.push({
        version: 1,
        code: 'catalog-owned-artifact-excluded',
        severity: 'warning',
        message: `Catalog page ${page.pathname} was excluded because Astro-AEO owns that artifact path.`,
        pathname: page.pathname,
        ...(page.sourcePath ? { sourcePath: page.sourcePath } : {}),
      });
      return false;
    }
    const origin = page.origin === undefined ? null : normalizeOrigin(page.origin);
    if (origin && !configuredOrigins.has(origin)) {
      ctx.diagnostics.push({
        version: 1,
        code: 'catalog-unconfigured-origin',
        severity: 'warning',
        message: `Catalog page ${page.pathname} names an origin this project is not configured for and was excluded.`,
        pathname: page.pathname,
        ...(page.sourcePath ? { sourcePath: page.sourcePath } : {}),
      });
      return false;
    }
    return true;
  });
  if (catalogPages.length) {
    logger.info(`astro-aeo: ${catalogPages.length} page(s) contributed by catalogs`);
  }
  return { loadedCatalogs, catalogPages };
}
