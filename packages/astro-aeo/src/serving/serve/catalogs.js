// @ts-check
// Runtime catalog listing, revalidation and merging. The listing caches live only here.
import { normalizeVersionPages } from '../../corpus/versions/version-pages.js';
import { absoluteUrl } from '../../page/page-model.js';
import { normalizeCatalogPathname } from '../../shared/match.js';
import { pageCatalogIdentity } from '../../page/page-identity.js';
import { astroRouteLocale, normalizeOrigin } from '../../shared/locale.js';
import { catalogRuntimePath, effectiveSiteUrl } from './site.js';

/** @typedef {import('../serve.js').Runtime} Runtime */
/** @typedef {import('../serve.js').RuntimeCatalogLoader} RuntimeCatalogLoader */
/** @typedef {import('../serve.js').RuntimeCatalogListing} RuntimeCatalogListing */

/** @type {WeakMap<Runtime, { loaders: RuntimeCatalogLoader[]; siteUrl: string; listings: Promise<RuntimeCatalogListing>[]; pages: Promise<import('../../page.js').PageDescriptor[]> }>} */
const runtimeCatalogPages = new WeakMap();

/** @type {WeakMap<Runtime, Promise<void>>} */
const pendingCatalogRefreshes = new WeakMap();

/**
 * Outside development a catalog is listed once per process unless its
 * `revalidate` window allows a fresh listing. Each loader keeps its own
 * listing, so a live CMS catalog refreshes without re-listing static ones, and
 * the merged inventory (with its warnings) is rebuilt only when a listing
 * changed. A failed listing is kept only by catalogs without `revalidate`; a
 * revalidating catalog whose refresh fails keeps its last successful listing.
 * Refreshing a successful listing never blocks a request: the last inventory is
 * served until the fresh one has merged. A listing that never succeeded is
 * awaited, because there is nothing to serve in its place.
 *
 * @param {RuntimeCatalogLoader[]} loaders
 * @param {Runtime} runtime
 * @param {string} [origin]
 * @param {() => number} [now]
 */
export function runtimeCatalogPagesFor(loaders, runtime, origin, now = Date.now) {
  const siteUrl = effectiveSiteUrl(runtime, origin);
  if (runtime.command === 'dev') return loadRuntimeCatalogPages(loaders, runtime, siteUrl);
  const context = catalogContext(runtime, siteUrl);
  const cached = runtimeCatalogPages.get(runtime);
  if (cached && cached.loaders === loaders && cached.siteUrl === siteUrl) {
    let refreshed = false;
    let servesStale = true;
    const listings = cached.listings.map((listing, index) => {
      const loader = loaders[index];
      if (!isRevalidating(loader)) return listing;
      const next = revalidatedListing(listing, loader, context, now);
      if (next !== listing) {
        refreshed = true;
        if (!settledListings.get(listing)?.listed) servesStale = false;
      }
      return next;
    });
    if (!refreshed) return cached.pages;
    const pages = mergeRuntimeCatalogListings(listings, runtime, siteUrl);
    if (!servesStale) {
      runtimeCatalogPages.set(runtime, { loaders, siteUrl, listings, pages });
      return pages;
    }
    // Later requests share the refresh in flight and keep the last inventory until it merges.
    const entry = { loaders, siteUrl, listings, pages: cached.pages };
    runtimeCatalogPages.set(runtime, entry);
    const pending = pages
      .then(
        () => {
          if (runtimeCatalogPages.get(runtime) === entry) entry.pages = pages;
        },
        () => {},
      )
      .finally(() => {
        if (pendingCatalogRefreshes.get(runtime) === pending)
          pendingCatalogRefreshes.delete(runtime);
      });
    pendingCatalogRefreshes.set(runtime, pending);
    return cached.pages;
  }
  const listings = loaders.map((loader) => listRuntimeCatalog(loader, context, now));
  const pages = mergeRuntimeCatalogListings(listings, runtime, siteUrl);
  runtimeCatalogPages.set(runtime, { loaders, siteUrl, listings, pages });
  return pages;
}

/**
 * The background catalog refresh still running for this runtime, if any. The
 * request that started it does not wait for it, and Cloudflare Workers cancel
 * work a finished request left behind, which would leave the refresh unsettled
 * and the stale inventory in place for the life of the isolate. The middleware
 * hands this promise to the platform's `waitUntil` so the refresh can finish.
 * It never rejects.
 * @param {Runtime} runtime
 * @returns {Promise<void> | undefined}
 */
export function pendingRuntimeCatalogRefresh(runtime) {
  return pendingCatalogRefreshes.get(runtime);
}

/** Read only the last existing inventory, never trigger discovery for analytics.
 * @param {Runtime} runtime
 */
export function cachedRuntimeCatalogPages(runtime) {
  return runtimeCatalogPages.get(runtime)?.pages;
}

/** @param {RuntimeCatalogLoader | undefined} loader @returns {loader is RuntimeCatalogLoader & { revalidate: number }} */
function isRevalidating(loader) {
  return (
    typeof loader?.revalidate === 'number' &&
    Number.isFinite(loader.revalidate) &&
    loader.revalidate >= 0
  );
}

/**
 * Settled listings carry their expiry; one still in flight is shared.
 * @param {Promise<RuntimeCatalogListing>} listing
 * @param {RuntimeCatalogLoader & { revalidate: number }} loader
 * @param {import('../../page.js').CatalogContext} context
 * @param {() => number} now
 */
function revalidatedListing(listing, loader, context, now) {
  const settled = settledListings.get(listing);
  if (!settled || now() < settled.expiresAt) return listing;
  return listRuntimeCatalog(loader, context, now, settled);
}

/** @type {WeakMap<Promise<RuntimeCatalogListing>, RuntimeCatalogListing>} */
const settledListings = new WeakMap();

/**
 * @param {RuntimeCatalogLoader} loader
 * @param {import('../../page.js').CatalogContext} context
 * @param {() => number} now
 * @param {RuntimeCatalogListing} [previous] the expired listing a refresh replaces
 * @returns {Promise<RuntimeCatalogListing>}
 */
function listRuntimeCatalog(loader, context, now, previous) {
  const listing = (async () => {
    try {
      const catalog = await loader.load();
      if (typeof catalog?.listPages !== 'function') throw new Error('no listPages() export');
      const listed = await catalog.listPages(context);
      const expiresAt = isRevalidating(loader) ? now() + loader.revalidate * 1000 : Infinity;
      return { listed: Array.isArray(listed) ? listed : [], expiresAt };
    } catch {
      // A failed refresh serves the last good listing and retries after another window.
      if (isRevalidating(loader) && previous?.listed) {
        console.warn(
          `astro-aeo: the runtime page catalog "${loader.module}" failed; its last listing is kept.`,
        );
        return { listed: previous.listed, expiresAt: now() + loader.revalidate * 1000 };
      }
      console.warn(
        `astro-aeo: the runtime page catalog "${loader.module}" failed and contributed nothing.`,
      );
      // A revalidating catalog retries on its next use instead of staying empty.
      return { listed: null, expiresAt: isRevalidating(loader) ? 0 : Infinity };
    }
  })();
  listing.then((settled) => settledListings.set(listing, settled));
  return listing;
}

/** @param {Runtime} runtime @param {string} siteUrl @returns {import('../../page.js').CatalogContext} */
function catalogContext(runtime, siteUrl) {
  return {
    command: runtime.command,
    siteUrl,
    base: runtime.site.base,
    trailingSlash: runtime.site.trailingSlash,
  };
}

/**
 * @param {RuntimeCatalogLoader[]} loaders
 * @param {Runtime} runtime
 * @param {string} siteUrl
 * @returns {Promise<import('../../page.js').PageDescriptor[]>}
 */
async function loadRuntimeCatalogPages(loaders, runtime, siteUrl) {
  const context = catalogContext(runtime, siteUrl);
  /** @type {Promise<RuntimeCatalogListing>[]} */
  const listings = [];
  for (const loader of loaders) {
    const listing = listRuntimeCatalog(loader, context, Date.now);
    await listing;
    listings.push(listing);
  }
  return mergeRuntimeCatalogListings(listings, runtime, siteUrl);
}

/**
 * Validate and de-duplicate catalog listings in loader order.
 * @param {Promise<RuntimeCatalogListing>[]} listings
 * @param {Runtime} runtime
 * @param {string} siteUrl
 * @returns {Promise<import('../../page.js').PageDescriptor[]>}
 */
async function mergeRuntimeCatalogListings(listings, runtime, siteUrl) {
  /** @type {import('../../page.js').PageDescriptor[]} */
  const descriptors = [];
  const seen = new Set();
  for (const pending of listings) {
    const listing = await pending;
    if (!listing.listed) continue;
    for (const value of listing.listed) {
      const descriptorOrigin = value?.origin === undefined ? null : normalizeOrigin(value.origin);
      if (value?.origin !== undefined && descriptorOrigin === null) {
        console.warn(
          'astro-aeo: a runtime page catalog returned an invalid origin; its descriptor was ignored.',
        );
        continue;
      }
      const configuredSiteOrigin = normalizeOrigin(runtime.site.siteUrl);
      const configuredOrigins = new Set([
        ...(runtime.site.i18n?.origins ?? []),
        ...(configuredSiteOrigin ? [configuredSiteOrigin] : []),
      ]);
      if (
        descriptorOrigin &&
        (!configuredOrigins.has(descriptorOrigin) || descriptorOrigin !== normalizeOrigin(siteUrl))
      ) {
        console.warn(
          'astro-aeo: a runtime page catalog origin did not match the active configured Astro origin; its descriptor was ignored.',
        );
        continue;
      }
      const pathname = normalizeCatalogPathname(value?.pathname);
      if (pathname === null) {
        console.warn(
          'astro-aeo: a runtime page catalog returned an unsafe or non-root-relative pathname; it was ignored.',
        );
        continue;
      }
      const canonicalPathname = catalogRuntimePath(pathname).canonical;
      const identity = pageCatalogIdentity(
        descriptorOrigin ?? normalizeOrigin(siteUrl) ?? '',
        canonicalPathname,
      );
      if (seen.has(identity)) {
        console.warn(
          `astro-aeo: more than one runtime catalog described ${pathname}; the first descriptor wins.`,
        );
        continue;
      }
      seen.add(identity);
      descriptors.push({
        ...value,
        pathname,
        ...(descriptorOrigin ? { origin: descriptorOrigin } : {}),
      });
    }
  }
  if (!runtime.config.corpus.versions) return descriptors;
  const normalized = normalizeVersionPages(
    descriptors.map((descriptor) => {
      const locale =
        descriptor.locale ??
        (runtime.site.i18n
          ? astroRouteLocale(descriptor.pathname, descriptor.origin ?? siteUrl, runtime.site.i18n)
              ?.locale
          : undefined) ??
        descriptor.language;
      return {
        ...descriptor,
        url: absoluteUrl(
          siteUrl,
          runtime.site.base,
          descriptor.pathname,
          runtime.site.trailingSlash,
        ),
        ...(locale ? { locale } : {}),
      };
    }),
    runtime.config.corpus.versions,
    { base: runtime.site.base, i18n: runtime.site.i18n },
  );
  if (normalized.diagnostics.length)
    console.warn(
      'astro-aeo: versioned catalog relationships could not be normalized; corpus validation will fail closed.',
    );
  return normalized.pages;
}
