// @ts-check
// Request-time base, origin, locale-snapshot and path helpers.
import { basePrefix } from '../../page/page-model.js';
import { inspectRootPathname } from '../../shared/match.js';
import { isLocalDevelopmentHostname } from '../../shared/html/canonical.js';
import { normalizeOrigin } from '../../shared/locale.js';

/** @typedef {import('../serve.js').Runtime} Runtime */

/**
 * @param {string} pathname
 * @param {string} base
 * @returns {string}
 */
export function stripBase(pathname, base) {
  const configured = basePrefix(base);
  const prefix = inspectRootPathname(configured)?.decoded ?? configured;
  if (!prefix || (pathname !== prefix && !pathname.startsWith(`${prefix}/`))) return pathname;
  return pathname.slice(prefix.length) || '/';
}

/** @param {Runtime} runtime @param {string} [origin] @returns {string} */
export function effectiveSiteUrl(runtime, origin) {
  const requestOrigin = normalizeOrigin(origin ?? '');
  const configuredOrigins = runtime.site.i18n?.origins ?? [];
  if (requestOrigin && configuredOrigins.includes(requestOrigin)) return requestOrigin;
  return runtime.site.siteUrl || requestOrigin || '';
}

/**
 * Resolve the exact configured host allowed to serve origin-scoped artifacts.
 * Projects without a stable site retain the historical request-origin mode.
 * @param {Runtime} runtime
 * @param {string} requestOrigin
 * @returns {string|null}
 */
export function runtimeArtifactOrigin(runtime, requestOrigin) {
  const requested = normalizeOrigin(requestOrigin);
  if (!requested) return null;
  const configured = [
    ...new Set([
      ...(runtime.site.i18n?.origins ?? []),
      ...(normalizeOrigin(runtime.site.siteUrl)
        ? [/** @type {string} */ (normalizeOrigin(runtime.site.siteUrl))]
        : []),
    ]),
  ];
  if (configured.length === 0) return requested;
  if (configured.includes(requested)) return requested;
  // A request that already names a configured public hostname (for example
  // `Host: adapter.example.com` against a local HTTP listener) is the configured
  // origin. Loopback hosts are excluded here and handled only for local commands.
  const requestedHost = originHostname(requested);
  if (requestedHost && !isLocalDevelopmentHostname(requestedHost)) {
    for (const origin of configured) {
      if (originHostname(origin) === requestedHost) return origin;
    }
  }
  // The Astro dev server and local `astro preview` necessarily run on a loopback
  // origin while generated links and host profiles retain the configured public
  // site. Production must not treat Host: localhost as the configured origin.
  if (
    (runtime.command === 'dev' || runtime.command === 'preview') &&
    isLocalDevelopmentOrigin(requested)
  ) {
    return normalizeOrigin(runtime.site.siteUrl) ?? requested;
  }
  return null;
}

/** @param {string} origin */
function isLocalDevelopmentOrigin(origin) {
  return isLocalDevelopmentHostname(originHostname(origin));
}

/** @param {string} origin */
function originHostname(origin) {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Preserve the stable runtime object used by caches while supplying a request
 * origin to the source-agnostic page builder when Astro has no configured site.
 * @param {Runtime} runtime
 * @param {string} [origin]
 * @returns {Runtime['site']}
 */
export function siteForRequest(runtime, origin) {
  const siteUrl = effectiveSiteUrl(runtime, origin);
  const stableSiteUrl = runtime.site.stableSiteUrl ?? runtime.site.siteUrl;
  return siteUrl === runtime.site.siteUrl && stableSiteUrl === runtime.site.stableSiteUrl
    ? runtime.site
    : { ...runtime.site, siteUrl, stableSiteUrl };
}

/** @param {any} page @param {any} routeLocale @param {import('../../shared/locale.js').LocaleSnapshot} snapshot @param {string} activeOrigin */
export function expectedPageOrigin(page, routeLocale, snapshot, activeOrigin) {
  if (!snapshot.primaryOrigin && snapshot.origins.length === 0) return activeOrigin;
  const locale = snapshot.locales.find((entry) => entry.locale === page.locale) ?? routeLocale;
  const expected = normalizeOrigin(locale?.origin) ?? normalizeOrigin(snapshot.primaryOrigin);
  return expected ?? normalizeOrigin(page.origin) ?? activeOrigin;
}

/** @param {string} origin @returns {import('../../shared/locale.js').LocaleSnapshot} */
export function emptyLocaleSnapshot(origin) {
  const normalized = normalizeOrigin(origin) ?? undefined;
  return {
    locales: [],
    ...(normalized ? { primaryOrigin: normalized } : {}),
    origins: normalized ? [normalized] : [],
    prefixDefaultLocale: false,
    manual: false,
  };
}

/** @param {string} pathname @returns {string} */
function normalizeRuntimePath(pathname) {
  if (!pathname || pathname === '/') return '/';
  return `/${pathname.replace(/^\/+|\/+$/g, '')}`;
}

/**
 * Keep an already-decoded request or Astro route key for matching while
 * retaining a valid URL spelling for rewrites and emitted links.
 * @param {string} pathname
 * @returns {{ canonical: string; publicPathname: string }}
 */
export function canonicalRuntimePath(pathname) {
  const normalized = normalizeRuntimePath(pathname);
  return { canonical: normalized, publicPathname: encodeURI(normalized) };
}

/**
 * Dynamic route generation already applies Astro's reserved-character escaping.
 * Preserve that public spelling while deriving the decoded route identity used
 * by middleware and inventory overlays.
 * @param {string} pathname
 * @returns {{ canonical: string; publicPathname: string }}
 */
export function generatedRuntimePath(pathname) {
  const publicPathname = new URL(pathname, 'https://astro-aeo.invalid').pathname;
  return {
    canonical: normalizeRuntimePath(decodeURI(publicPathname)),
    publicPathname,
  };
}

/**
 * Catalog pathnames use URL spelling, unlike already-decoded request and Astro
 * route keys. Decode them exactly once before matching those canonical keys.
 * @param {string} pathname
 * @returns {{ canonical: string; publicPathname: string }}
 */
export function catalogRuntimePath(pathname) {
  const normalized = normalizeRuntimePath(pathname);
  const inspected = inspectRootPathname(normalized);
  const canonical = inspected ? normalizeRuntimePath(inspected.decoded) : normalized;
  return { canonical, publicPathname: encodeURI(canonical) };
}
