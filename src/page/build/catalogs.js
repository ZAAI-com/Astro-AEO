// @ts-check
import { extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isPageVersion, isVersionGroup } from '../page-version.js';
import { normalizeCatalogPathname, normalizePath } from '../../shared/match.js';
import { pageCatalogIdentity } from '../page-identity.js';
import { toIsoTimestamp } from '../page-model.js';
import { normalizeOrigin } from '../../shared/locale.js';

/**
 * Loading the page catalogs a project configured.
 *
 * Build-only, and deliberately not part of `astro-aeo/page`: that subpath is the
 * public surface a page imports, and it should stay `defineAeoPage` plus types.
 */

/** @typedef {{ module: string; specifier: string; namespace: any; revalidate?: number | false }} LoadedCatalogModule */

const UNSUPPORTED_LOCAL_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.jsx', '.astro']);
const FILE_URL = /^file:/i;

/**
 * Vite executes Astro integrations through a module runner and rewrites direct
 * dynamic imports. Some adapters close that runner before `config:done`, so use
 * an indirect native import for project-owned catalog modules.
 */
const nativeImport = /** @type {(specifier: string) => Promise<any>} */ (
  new Function('specifier', 'return import(specifier)')
);

/** @param {string} specifier @returns {Promise<any>} */
export function importCatalogModule(specifier) {
  return nativeImport(specifier);
}

/**
 * Resolve a catalog the same way for preflight, build collection, and runtime
 * bundling. Relative modules belong to the Astro project root; bare specifiers
 * remain package imports.
 * @param {string} specifier
 * @param {string} projectRoot
 * @returns {string}
 */
export function resolveCatalogSpecifier(specifier, projectRoot) {
  if (FILE_URL.test(specifier)) {
    try {
      return new URL(specifier).href;
    } catch {
      return specifier;
    }
  }
  if (specifier.startsWith('.') || isAbsolute(specifier)) {
    const suffixAt = specifier.search(/[?#]/);
    const pathname = suffixAt === -1 ? specifier : specifier.slice(0, suffixAt);
    const suffix = suffixAt === -1 ? '' : specifier.slice(suffixAt);
    return `${pathToFileURL(resolve(projectRoot, pathname)).href}${suffix}`;
  }
  return specifier;
}

/**
 * Import catalogs before Vite creates the runtime graph. A module that cannot
 * resolve, parse, or evaluate is omitted from that graph and cannot fail a
 * consumer's server build or startup.
 * @param {{ module: string; revalidate?: number | false }[]} catalogs
 * @param {string} projectRoot
 * @param {{ warn: (m: string) => void }} logger
 * @param {import('../../index.js').Diagnostic[]} [diagnostics]
 * @param {(specifier: string) => Promise<any>} [load]
 * @returns {Promise<LoadedCatalogModule[]>}
 */
export async function preloadCatalogModules(
  catalogs,
  projectRoot,
  logger,
  diagnostics = [],
  load = importCatalogModule,
) {
  /** @type {LoadedCatalogModule[]} */
  const loaded = [];
  for (const catalog of catalogs) {
    const specifier = resolveCatalogSpecifier(catalog.module, projectRoot);
    const extension = localCatalogExtension(catalog.module, specifier);
    if (extension && UNSUPPORTED_LOCAL_EXTENSIONS.has(extension)) {
      reportCatalogDiagnostic(diagnostics, logger, {
        code: 'catalog-unsupported-module-format',
        message:
          `astro-aeo: the page catalog "${catalog.module}" uses ${extension}, but catalogs are loaded directly by Node and must be compiled to .js, .mjs, or .cjs so they work on every supported Node version; it contributed nothing.`,
        sourcePath: catalog.module,
      });
      continue;
    }
    try {
      loaded.push({
        module: catalog.module,
        specifier,
        namespace: await load(specifier),
        ...(catalog.revalidate === undefined ? {} : { revalidate: catalog.revalidate }),
      });
    } catch {
      reportCatalogDiagnostic(diagnostics, logger, {
        code: 'catalog-load-failed',
        message: `astro-aeo: the page catalog "${catalog.module}" failed to load, so it contributed nothing.`,
        sourcePath: catalog.module,
      });
    }
  }
  return loaded;
}

/**
 * Return the extension only for project-local modules. Bare package specifiers
 * may expose compiled JavaScript through their exports map regardless of the
 * package subpath's spelling, so Node remains the authority for those.
 * @param {string} module
 * @param {string} specifier
 * @returns {string | null}
 */
function localCatalogExtension(module, specifier) {
  if (!module.startsWith('.') && !isAbsolute(module) && !FILE_URL.test(module)) {
    return null;
  }
  try {
    const pathname = FILE_URL.test(specifier)
      ? fileURLToPath(new URL(specifier))
      : specifier.replace(/[?#].*$/, '');
    return extname(pathname).toLowerCase();
  } catch {
    return extname(module.replace(/[?#].*$/, '')).toLowerCase();
  }
}

/**
 * Load the configured page catalogs.
 *
 * Astro supplies concrete `getStaticPaths()` results to static builds, and the
 * development runtime can enumerate prerendered dynamic routes. Catalogs cover
 * on-demand, CMS-only, synthetic, and otherwise external inventory, or overlay
 * concrete paths with exact authored source and metadata. Astro-AEO never crawls.
 *
 * @param {{ module: string }[]} catalogs
 * @param {(specifier: string) => Promise<any>} load
 * @param {{ warn: (m: string) => void }} logger
 * @param {import('../../page.js').CatalogContext} context
 * @param {import('../../index.js').Diagnostic[]} [diagnostics]
 * @returns {Promise<{ pages: import('../../page.js').PageDescriptor[]; inventoryComplete: boolean }>}
 */
export async function loadCatalogPages(catalogs, load, logger, context, diagnostics = []) {
  /** @type {import('../../page.js').PageDescriptor[]} */
  const pages = [];
  const seen = new Set();
  let inventoryComplete = true;
  for (const catalog of catalogs) {
    try {
      const mod = await load(catalog.module);
      const impl = mod?.default ?? mod;
      if (typeof impl?.listPages !== 'function') {
        inventoryComplete = false;
        reportCatalogDiagnostic(diagnostics, logger, {
          code: 'catalog-missing-list-pages',
          message: `astro-aeo: the page catalog "${catalog.module}" has no listPages() export, so it contributed nothing.`,
          sourcePath: catalog.module,
        });
        continue;
      }
      const listed = await impl.listPages(context);
      for (const entry of Array.isArray(listed) ? listed : []) {
        const pathname = normalizeCatalogPathname(entry?.pathname);
        if (pathname !== null) {
          const origin = entry?.origin === undefined ? null : normalizeOrigin(entry.origin);
          if (entry?.origin !== undefined && origin === null) {
            // A dropped page still exists on the site. Reporting a complete inventory
            // here would let IndexNow read its absence as a removal.
            inventoryComplete = false;
            reportCatalogDiagnostic(diagnostics, logger, {
              code: 'catalog-invalid-origin',
              message: `astro-aeo: catalog page ${pathname} has an invalid origin and was ignored.`,
              pathname,
              sourcePath: catalog.module,
            });
            continue;
          }
          const identity = pageCatalogIdentity(origin, pathname);
          if (seen.has(identity)) {
            reportCatalogDiagnostic(diagnostics, logger, {
              code: 'catalog-path-conflict',
              message: `astro-aeo: more than one page catalog described ${pathname}; the first descriptor wins.`,
              pathname,
              sourcePath: catalog.module,
            });
            continue;
          }
          seen.add(identity);
          const lastModified = toIsoTimestamp(entry.lastModified);
          const published = toIsoTimestamp(entry.dates?.published);
          const modified = toIsoTimestamp(entry.dates?.modified);
          if (entry.lastModified && !lastModified) {
            reportCatalogDiagnostic(diagnostics, logger, {
              code: 'catalog-invalid-last-modified',
              message: `astro-aeo: catalog page ${pathname} has an invalid lastModified value and it was ignored.`,
              pathname,
              sourcePath: catalog.module,
            });
          }
          for (const [field, input, normalized] of [
            ['published', entry.dates?.published, published],
            ['modified', entry.dates?.modified, modified],
          ]) {
            if (input && !normalized) {
              reportCatalogDiagnostic(diagnostics, logger, {
                code: 'catalog-invalid-date',
                message: `astro-aeo: catalog page ${pathname} has an invalid dates.${field} value and it was ignored.`,
                pathname,
                sourcePath: catalog.module,
              });
            }
          }
          if (entry.version !== undefined && !isPageVersion(entry.version)) {
            reportCatalogDiagnostic(diagnostics, logger, {
              code: 'catalog-invalid-version',
              message: `astro-aeo: catalog page ${pathname} has an invalid version label and it was ignored.`,
              pathname,
              sourcePath: catalog.module,
            });
          }
          const directives = entry.directives && typeof entry.directives === 'object' && !Array.isArray(entry.directives)
            ? Object.fromEntries(
                ['index', 'includeInLlms', 'includeInLlmsFull', 'generateMarkdown']
                  .filter((key) => typeof entry.directives[key] === 'boolean')
                  .map((key) => [key, entry.directives[key]]),
              )
            : undefined;
          pages.push({
            pathname,
            ...(origin ? { origin } : {}),
            ...(typeof entry.locale === 'string' ? { locale: entry.locale } : {}),
            ...(entry.alternates !== undefined ? { alternates: entry.alternates } : {}),
            ...(typeof entry.title === 'string' ? { title: entry.title } : {}),
            ...(typeof entry.description === 'string' ? { description: entry.description } : {}),
            ...(typeof entry.image === 'string' ? { image: entry.image } : {}),
            ...(typeof entry.language === 'string' ? { language: entry.language } : {}),
            ...(isPageVersion(entry.version) ? { version: entry.version } : {}),
            ...(isVersionGroup(entry.versionGroup) ? { versionGroup: entry.versionGroup } : {}),
            ...(typeof entry.markdown === 'string' ? { markdown: entry.markdown } : {}),
            ...(entry.dates && typeof entry.dates === 'object' && !Array.isArray(entry.dates)
              ? {
                  dates: {
                    ...(published ? { published } : {}),
                    ...(modified ? { modified } : {}),
                  },
                }
              : {}),
            ...(Array.isArray(entry.authors) ? { authors: entry.authors } : {}),
            ...(Array.isArray(entry.entities) ? { entities: entry.entities } : {}),
            ...(directives ? { directives } : {}),
            ...(lastModified ? { lastModified } : {}),
            ...(typeof entry.sourcePath === 'string' ? { sourcePath: entry.sourcePath } : {}),
            ...(entry.source && typeof entry.source === 'object' ? { source: entry.source } : {}),
            ...(entry.extraction && typeof entry.extraction === 'object'
              ? { extraction: entry.extraction }
              : {}),
            ...(entry.rendering === 'prerendered' || entry.rendering === 'on-demand'
              ? { rendering: entry.rendering }
              : {}),
            ...(typeof entry.routePattern === 'string' ? { routePattern: entry.routePattern } : {}),
          });
        } else {
          // Same reasoning as catalog-invalid-origin: the page was silently dropped.
          inventoryComplete = false;
          reportCatalogDiagnostic(diagnostics, logger, {
            code: 'catalog-invalid-pathname',
            message: `astro-aeo: the page catalog "${catalog.module}" returned an unsafe or non-root-relative pathname, so it was ignored.`,
            sourcePath: catalog.module,
          });
        }
      }
    } catch (err) {
      inventoryComplete = false;
      reportCatalogDiagnostic(diagnostics, logger, {
        code: 'catalog-load-failed',
        message: `astro-aeo: the page catalog "${catalog.module}" failed to load, so it contributed nothing: ${
          err instanceof Error ? err.message : String(err)
        }`,
        sourcePath: catalog.module,
      });
    }
  }
  return { pages, inventoryComplete };
}

/**
 * @param {import('../../index.js').Diagnostic[]} diagnostics
 * @param {{ warn: (m: string) => void }} logger
 * @param {{ code: string; message: string; pathname?: string; sourcePath?: string }} finding
 */
function reportCatalogDiagnostic(diagnostics, logger, finding) {
  logger.warn(finding.message);
  diagnostics.push({ version: 1, severity: 'warning', ...finding });
}

/**
 * Enrich concrete routes with descriptors, then append catalog-only routes.
 * Concrete discovery owns the route; a descriptor supplies facts Astro does not.
 * @param {{ pathname: string }[]} concrete
 * @param {import('../../page.js').PageDescriptor[]} catalog
 * @returns {import('../../page.js').PageDescriptor[]}
 */
export function mergeCatalogPages(concrete, catalog) {
  const merged = new Map();
  for (const page of concrete) {
    const pathname = normalizePath(page.pathname || '/');
    const origin = /** @type {{ origin?: string }} */ (page).origin;
    const identity = pageCatalogIdentity(origin === undefined ? null : normalizeOrigin(origin), pathname);
    if (!merged.has(identity)) merged.set(identity, { ...page, pathname });
  }
  for (const descriptor of catalog) {
    const pathname = normalizeCatalogPathname(descriptor.pathname);
    if (pathname === null) continue;
    const origin = descriptor.origin === undefined ? null : normalizeOrigin(descriptor.origin);
    const identity = pageCatalogIdentity(origin, pathname);
    merged.set(identity, { ...(merged.get(identity) ?? {}), ...descriptor, pathname });
  }
  return [...merged.values()];
}
