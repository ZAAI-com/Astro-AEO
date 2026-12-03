// @ts-check
import { fileURLToPath } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import { canonicalRuntimePath } from './route-paths.js';

/**
 * Astro reports the bound address, which may be a wildcard when `--host` is
 * used. A wildcard is not a destination, so the loopback address for the same
 * family is used instead. The port always comes from Astro.
 * @param {{ address?: string; family?: string | number; port?: number }} address
 * @returns {string}
 */
export function loopbackOrigin(address) {
  const port = address.port;
  const family = String(address.family ?? '').toLowerCase();
  const ipv6 = family === 'ipv6' || family === '6' || (address.address ?? '').includes(':');
  const wildcard = !address.address || address.address === '0.0.0.0' || address.address === '::';
  const host = wildcard ? (ipv6 ? '::1' : '127.0.0.1') : address.address;
  return `http://${ipv6 ? `[${host}]` : host}${port ? `:${port}` : ''}`;
}

/**
 * An on-demand page route puts pages outside the build's reach, and more than one
 * configured origin cannot be answered by one static file, so either keeps the
 * corpus with request-time middleware.
 * @param {boolean} hasOnDemandProjectPage
 * @param {import('../shared/locale.js').LocaleSnapshot | undefined | null} localeSnapshot
 */
export function runtimeOwnsCorpus(hasOnDemandProjectPage, localeSnapshot) {
  return hasOnDemandProjectPage || (localeSnapshot?.origins?.length ?? 0) > 1;
}

/**
 * @param {Map<string, string>} routeEntrypoints
 * @param {string} projectRoot
 * @returns {{ pathname: string; path: string; specifier: string; kind: 'markdown'|'mdx' }[]}
 */
export function runtimeMarkdownSourceEntries(routeEntrypoints, projectRoot) {
  /** @type {{ pathname: string; path: string; specifier: string; kind: 'markdown'|'mdx' }[]} */
  const sources = [];
  if (!projectRoot) return sources;
  for (const [pathname, entrypoint] of routeEntrypoints) {
    const cleaned = entrypoint.replace(/[?#].*$/, '');
    if (!/\.mdx?$/.test(cleaned)) continue;
    const path = cleaned.startsWith('file:')
      ? fileURLToPath(cleaned)
      : isAbsolute(cleaned)
        ? cleaned
        : resolve(projectRoot, cleaned);
    sources.push({
      pathname: canonicalRuntimePath(pathname),
      path: entrypoint,
      specifier: path,
      kind: cleaned.endsWith('.mdx') ? 'mdx' : 'markdown',
    });
  }
  return sources;
}

/**
 * @param {string} entrypoint
 * @param {string} projectRoot
 * @returns {string}
 */
export function resolveRouteEntrypoint(entrypoint, projectRoot) {
  const cleaned = entrypoint.replace(/[?#].*$/, '');
  if (cleaned.startsWith('file:')) return fileURLToPath(cleaned);
  return isAbsolute(cleaned) ? cleaned : resolve(projectRoot, cleaned);
}

/**
 * Escape the literal directory portion of a root-relative Vite glob. The
 * appended globstar remains active so every page extension stays eligible.
 *
 * @param {string} value
 * @returns {string}
 */
export function escapeViteGlobPath(value) {
  return value
    .replaceAll('\\', '/')
    .replace(/(?<!\\)([()[\]{}*?|]|^!|[!+@](?=\())/g, '\\$&');
}
