// @ts-check
import { isLocalDevelopmentHostname } from './html/canonical.js';
import { parseDocument } from './html/html-document.js';

/**
 * @typedef {{ locale: string; path: string; language: string; aliases: string[]; origin?: string }} NormalizedLocale
 * @typedef {{ locales: NormalizedLocale[]; defaultLocale?: string; defaultLanguage?: string; primaryOrigin?: string; origins: string[]; prefixDefaultLocale: boolean; manual: boolean }} LocaleSnapshot
 */

/**
 * Convert Astro's i18n configuration into serializable route and language
 * facts shared by static collection and middleware.
 * @param {any} i18n
 * @param {string} [siteUrl]
 * @returns {LocaleSnapshot}
 */
export function createLocaleSnapshot(i18n, siteUrl = '') {
  const primaryOrigin = normalizeOrigin(siteUrl) ?? undefined;
  if (!i18n || !Array.isArray(i18n.locales)) {
    return {
      locales: [],
      ...(primaryOrigin ? { primaryOrigin } : {}),
      origins: primaryOrigin ? [primaryOrigin] : [],
      prefixDefaultLocale: false,
      manual: false,
    };
  }
  const domains = i18n.domains && typeof i18n.domains === 'object' ? i18n.domains : {};
  /** @type {NormalizedLocale[]} */
  const locales = [];
  for (const entry of i18n.locales) {
    const path = typeof entry === 'string' ? entry : entry?.path;
    const codes =
      typeof entry === 'string' ? [entry] : Array.isArray(entry?.codes) ? entry.codes : [];
    if (typeof path !== 'string' || !path || codes.length === 0) continue;
    const language = canonicalLanguage(codes[0]);
    if (!language || language === 'x-default') continue;
    const aliases = [
      ...new Set(
        codes.flatMap((/** @type {unknown} */ code) => {
          const normalized = canonicalLanguage(code);
          return normalized && normalized !== 'x-default' ? [normalized] : [];
        }),
      ),
    ];
    const domainValue = domains[path] ?? domains[codes[0]];
    const origin = normalizeOrigin(domainValue);
    locales.push({ locale: path, path, language, aliases, ...(origin ? { origin } : {}) });
  }
  const defaultEntry = localeForAlias(i18n.defaultLocale, locales);
  const routing = i18n.routing;
  return {
    locales,
    ...(defaultEntry
      ? { defaultLocale: defaultEntry.locale, defaultLanguage: defaultEntry.language }
      : {}),
    ...(primaryOrigin ? { primaryOrigin } : {}),
    origins: [
      ...new Set([
        ...(primaryOrigin ? [primaryOrigin] : []),
        ...locales.flatMap((locale) => (locale.origin ? [locale.origin] : [])),
      ]),
    ],
    prefixDefaultLocale:
      routing && routing !== 'manual' ? routing.prefixDefaultLocale === true : false,
    manual: routing === 'manual',
  };
}

/** @param {unknown} value */
export function canonicalLanguage(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const candidate = value.trim().replace(/_/g, '-');
  if (candidate.toLowerCase() === 'x-default') return 'x-default';
  try {
    return Intl.getCanonicalLocales(candidate)[0] ?? null;
  } catch {
    return null;
  }
}

/** @param {unknown} value */
export function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Infer the Astro route locale without treating a default-locale unprefixed
 * route as unresolved. Domain mappings take precedence over path prefixes.
 * @param {string} pathname
 * @param {string | undefined} origin
 * @param {LocaleSnapshot} snapshot
 */
export function astroRouteLocale(pathname, origin, snapshot) {
  const normalizedOrigin = normalizeOrigin(origin ?? '');
  if (normalizedOrigin) {
    const domainLocales = snapshot.locales.filter((locale) => locale.origin === normalizedOrigin);
    if (domainLocales.length === 1) return domainLocales[0];
  }
  const first = pathname.split('/').filter(Boolean)[0];
  if (first) {
    const byPath = snapshot.locales.find((locale) => locale.path === decodeSegment(first));
    if (byPath) return byPath;
  }
  if (!snapshot.manual && !snapshot.prefixDefaultLocale && snapshot.defaultLocale) {
    return snapshot.locales.find((locale) => locale.locale === snapshot.defaultLocale) ?? null;
  }
  return null;
}

/**
 * Resolve a final page language and locale after semantic head enrichment.
 * @param {any} page
 * @param {LocaleSnapshot} snapshot
 * @param {{ unresolvedLanguage: 'default'|'error'|'exclude'; siteDefaultLocale?: string }} options
 */
export function resolvePageLocale(page, snapshot, options) {
  /** @type {import('../index.js').Diagnostic[]} */
  const diagnostics = [];
  if (page.localeFallback)
    return {
      page: { ...page, corpusExcluded: true },
      excluded: true,
      diagnostics: [
        localeDiagnostic(
          'starlight-fallback-locale-excluded',
          'info',
          'An untranslated Starlight fallback page was excluded from the requested locale corpus.',
          page.pathname,
        ),
      ],
    };
  const sources = page.languageSources ?? {};
  const semanticLanguage =
    page.language !== undefined && page.language !== sources.initial ? page.language : undefined;
  const present = semanticLanguage ?? sources.declared ?? sources.rendered;
  let language = present === undefined ? null : canonicalLanguage(present);
  if (present !== undefined && (!language || language === 'x-default')) {
    diagnostics.push(
      localeDiagnostic(
        'page-language-invalid',
        'error',
        'The page declared an invalid language and was excluded from corpora.',
        page.pathname,
      ),
    );
    return { page, excluded: true, diagnostics };
  }
  let locale = language ? localeForAlias(language, snapshot.locales) : null;
  if (!language) {
    const route = astroRouteLocale(page.pathname, page.origin, snapshot);
    if (route) {
      locale = route;
      language = route.language;
    }
  }
  // Default-language and site-default fallbacks only apply when the policy asks
  // for them. Otherwise `exclude` / `error` must reach their unresolved branch.
  if (options.unresolvedLanguage === 'default') {
    if (!language && snapshot.defaultLanguage) {
      locale = snapshot.locales.find((entry) => entry.locale === snapshot.defaultLocale) ?? null;
      language = snapshot.defaultLanguage;
    }
    const siteDefault = sources.siteDefault ?? options.siteDefaultLocale;
    if (!language && siteDefault) {
      language = canonicalLanguage(siteDefault);
      if (!language || language === 'x-default') {
        diagnostics.push(
          localeDiagnostic(
            'site-default-locale-invalid',
            'error',
            'site.defaultLocale is not a valid language tag.',
            page.pathname,
          ),
        );
        return { page, excluded: true, diagnostics };
      }
      locale = localeForAlias(language, snapshot.locales);
    }
  }
  if (
    !language &&
    snapshot.locales.length === 0 &&
    !options.siteDefaultLocale &&
    options.unresolvedLanguage === 'default'
  ) {
    return {
      page: {
        ...page,
        origin: normalizeOrigin(page.origin) ?? snapshot.primaryOrigin,
        locale: null,
      },
      excluded: false,
      diagnostics,
    };
  }
  if (!language) {
    if (options.unresolvedLanguage === 'exclude') {
      diagnostics.push(
        localeDiagnostic(
          'page-language-unresolved',
          'warning',
          'The page has no resolvable language and was excluded from corpora.',
          page.pathname,
        ),
      );
    } else {
      diagnostics.push(
        localeDiagnostic(
          'page-language-unresolved',
          'error',
          'The page has no resolvable language and was excluded from corpora.',
          page.pathname,
        ),
      );
    }
    return { page, excluded: true, diagnostics };
  }
  const resolvedLocale = locale?.locale ?? language;
  const resolvedOrigin = normalizeOrigin(page.origin) ?? locale?.origin ?? snapshot.primaryOrigin;
  return {
    page: {
      ...page,
      ...(resolvedOrigin ? { origin: resolvedOrigin } : {}),
      locale: resolvedLocale,
      language,
    },
    excluded: false,
    diagnostics,
  };
}

/**
 * Normalize alternates for a complete origin-scoped page collection and
 * validate local canonical/reciprocal relationships without network access.
 * @param {any[]} pages
 * @param {{ localDevelopment?: boolean }} [options] `localDevelopment` is set
 *   for `astro dev` and `astro preview`, where an http alternate on a local
 *   development host is expected even when the configured site is https.
 */
export function normalizePageAlternates(pages, options = {}) {
  /** @type {import('../index.js').Diagnostic[]} */
  const diagnostics = [];
  const normalizedPages = pages.map((page) => {
    // Plain http: is for local contexts only: a page served from a local
    // development host, or a dev or preview server. A production https build
    // keeps rejecting a stray localhost alternate.
    const localHttp = options.localDevelopment === true || isLocalDevelopmentUrl(page.url);
    const byLanguage = new Map();
    const blockedStructured = new Set();
    const structuredLanguages = new Set();
    for (const alternate of Array.isArray(page.alternates) ? page.alternates : []) {
      if (alternate?.kind === 'version') continue;
      const language = canonicalLanguage(alternate?.language ?? alternate?.lang);
      const url = alternateUrl(
        alternate?.url ?? alternate?.href,
        page.canonicalUrl ?? page.url,
        localHttp,
      );
      if (!language || !url) {
        diagnostics.push(
          localeDiagnostic(
            'hreflang-invalid',
            'error',
            'An invalid hreflang alternate was discarded.',
            page.pathname,
          ),
        );
        continue;
      }
      if (byLanguage.has(language) && byLanguage.get(language) !== url) {
        diagnostics.push(
          localeDiagnostic(
            'hreflang-duplicate-language',
            'error',
            `Conflicting ${language} alternates were discarded.`,
            page.pathname,
          ),
        );
        byLanguage.delete(language);
        blockedStructured.add(language);
        continue;
      }
      if (!blockedStructured.has(language)) {
        byLanguage.set(language, url);
        structuredLanguages.add(language);
      }
    }
    const blockedRendered = new Set();
    // Rendered hreflang links resolve against the served document URL, the way
    // browsers resolve them, so a canonical alias cannot repoint a relative
    // alternate onto another host or path.
    for (const alternate of extractRenderedAlternates(page.representations?.html, page.url)) {
      const language = canonicalLanguage(alternate.language);
      const url = alternateUrl(alternate.url, alternate.base ?? page.url, localHttp);
      if (!language || !url) {
        diagnostics.push(
          localeDiagnostic(
            'hreflang-invalid',
            'error',
            'An invalid rendered hreflang alternate was discarded.',
            page.pathname,
          ),
        );
        continue;
      }
      if (blockedStructured.has(language) || blockedRendered.has(language)) continue;
      if (byLanguage.has(language)) {
        if (byLanguage.get(language) !== url) {
          if (structuredLanguages.has(language)) {
            diagnostics.push(
              localeDiagnostic(
                'hreflang-structured-precedence',
                'error',
                `Rendered ${language} hreflang conflicted with the structured declaration and was discarded.`,
                page.pathname,
              ),
            );
          } else {
            diagnostics.push(
              localeDiagnostic(
                'hreflang-duplicate-language',
                'error',
                `Conflicting rendered ${language} alternates were discarded.`,
                page.pathname,
              ),
            );
            byLanguage.delete(language);
            blockedRendered.add(language);
          }
        }
        continue;
      }
      byLanguage.set(language, url);
    }
    return {
      ...page,
      alternates: [...byLanguage]
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([language, url]) => ({ language, url }))
        .concat(
          (Array.isArray(page.alternates) ? page.alternates : []).filter(
            (/** @type {any} */ alternate) => alternate?.kind === 'version',
          ),
        ),
    };
  });
  // Index normalized pages by every URL a local hreflang target can name. The
  // served URL goes in first so a canonical always wins a key they share. Keying
  // on something other than the compared value is what makes the canonical check
  // reachable; compare src/discovery/sitemap/build/sitemap-validate.js, which
  // indexes by route.
  /** @type {Map<string, any>} */
  const byLocalUrl = new Map();
  for (const page of normalizedPages) {
    if (typeof page.url === 'string' && !byLocalUrl.has(page.url)) byLocalUrl.set(page.url, page);
  }
  for (const page of normalizedPages) {
    if (typeof page.canonicalUrl === 'string') byLocalUrl.set(page.canonicalUrl, page);
  }
  for (const page of normalizedPages) {
    const identity = page.canonicalUrl ?? page.url;
    for (const alternate of page.alternates) {
      if (alternate.kind === 'version') continue;
      const target = byLocalUrl.get(alternate.url);
      if (!target) continue;
      const defaultUrl = page.alternates.find(
        (/** @type {any} */ candidate) => candidate.language === 'x-default',
      )?.url;
      const targetDefault = target.alternates.find(
        (/** @type {any} */ candidate) => candidate.language === 'x-default',
      )?.url;
      if (defaultUrl && targetDefault && defaultUrl !== targetDefault) {
        diagnostics.push(
          localeDiagnostic(
            'hreflang-x-default-conflict',
            'error',
            'Known alternate pages disagree on their x-default target.',
            page.pathname,
          ),
        );
      }
      if (urlOrigin(identity) !== urlOrigin(alternate.url)) continue;
      // A target that declares no canonical URL cannot be proven non-canonical.
      if (target.canonicalUrl && target.canonicalUrl !== alternate.url) {
        diagnostics.push(
          localeDiagnostic(
            'hreflang-canonical-conflict',
            'error',
            'A local hreflang target is not canonical.',
            page.pathname,
          ),
        );
        continue;
      }
      const reciprocal = target.alternates.some(
        (/** @type {any} */ candidate) => candidate.url === identity,
      );
      if (!reciprocal) {
        diagnostics.push(
          localeDiagnostic(
            'hreflang-not-reciprocal',
            'error',
            'A local hreflang alternate is not reciprocal.',
            page.pathname,
          ),
        );
      }
    }
  }
  return { pages: normalizedPages, diagnostics };
}

/** @param {unknown} value */
function urlOrigin(value) {
  if (typeof value !== 'string') return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** @param {unknown} html @param {string} base */
function extractRenderedAlternates(html, base) {
  if (typeof html !== 'string' || !html) return [];
  try {
    const document = parseDocument(html);
    return [...document.querySelectorAll('link[hreflang]')].flatMap((element) => {
      const rel = (element.getAttribute('rel') ?? '').toLowerCase().split(/\s+/);
      return rel.includes('alternate')
        ? [{ language: element.getAttribute('hreflang'), url: element.getAttribute('href'), base }]
        : [];
    });
  } catch {
    return [];
  }
}

/**
 * Resolve an hreflang alternate. https: always qualifies; http: only on a local
 * development host and only in a local context. Credentials and fragments never
 * qualify.
 * @param {unknown} value @param {string} base @param {boolean} localHttp
 */
function alternateUrl(value, base, localHttp) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value, base);
    const allowed =
      url.protocol === 'https:' ||
      (localHttp && url.protocol === 'http:' && isLocalDevelopmentHostname(url.hostname));
    if (!allowed || url.username || url.password || url.hash) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** @param {unknown} value */
function isLocalDevelopmentUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    return isLocalDevelopmentHostname(new URL(value).hostname);
  } catch {
    return false;
  }
}

/** @param {unknown} value @param {NormalizedLocale[]} locales */
function localeForAlias(value, locales) {
  const language = canonicalLanguage(value);
  if (!language) return null;
  return (
    locales.find(
      (locale) =>
        locale.locale === value || locale.path === value || locale.aliases.includes(language),
    ) ?? null
  );
}

/** @param {string} value */
function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** @param {string} code @param {'warning'|'error'|'info'} severity @param {string} message @param {string} pathname */
function localeDiagnostic(code, severity, message, pathname) {
  return { version: /** @type {const} */ (1), code, severity, message, pathname };
}
