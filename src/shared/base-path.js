// @ts-check
// Astro `base` helpers shared across features. Edge-safe: no `node:` imports.

/**
 * The base as a path prefix: `''` for no base or `/`, otherwise the base without one
 * trailing slash.
 *
 * @param {string} base
 * @returns {string}
 */
export function basePrefix(base) {
  return base && base !== '/' ? base.replace(/\/$/, '') : '';
}

/**
 * Prefix a root-relative pathname with the base, exactly `basePrefix(base) + pathname`.
 *
 * @param {string} pathname
 * @param {string} base
 */
export function withBase(pathname, base) {
  const prefix = basePrefix(base);
  return prefix ? `${prefix}${pathname}` : pathname;
}

/**
 * Trim every leading and trailing slash and lead with one: `''` for no base, `/`, or a
 * base made only of slashes, and `/docs` for `docs`, `/docs/` or `//docs//`.
 *
 * @param {string | undefined} base
 */
export function normalizeBase(base) {
  const trimmed = (base ?? '').replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}` : '';
}
