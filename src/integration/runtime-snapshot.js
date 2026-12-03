// @ts-check
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  sitemapPathExists,
  sitemapPathMatchesRoute,
} from '../discovery/sitemap/build/sitemap-plan.js';
import { runtimeConfigProjection } from '../serving/build/serialize.js';
import { canonicalRuntimePath } from './route-paths.js';

/** @typedef {import('./state.js').IntegrationState} IntegrationState */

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
  return value.replaceAll('\\', '/').replace(/(?<!\\)([()[\]{}*?|]|^!|[!+@](?=\())/g, '\\$&');
}

/**
 * @param {IntegrationState} state
 * @returns {Record<string, unknown>}
 */
export function runtimeSnapshot(state) {
  const sitemapPath = state.config.discovery.robots.sitemapPath;
  const sitemapAvailable =
    Boolean(state.publicDir && sitemapPathExists(state.publicDir, sitemapPath)) ||
    sitemapPathMatchesRoute(sitemapPath, [...state.resolvedRoutePaths]);
  return {
    command: state.command,
    config: runtimeConfigProjection(state.config),
    site: {
      siteUrl: state.siteUrl,
      base: state.base,
      trailingSlash: state.trailingSlash,
      buildFormat: state.buildFormat,
      i18n: state.localeSnapshot,
    },
    sitemapAvailable,
    // The build wrote real corpus bytes, so a live render would be a second and
    // worse answer. Astro exposes injectRoute only in config:setup and has no
    // removeRoute, so the fallback routes cannot be withdrawn once the project
    // turns out to be fully prerendered. The runtime declines instead.
    buildOwnsCorpora: state.command !== 'dev' && !state.hasOnDemandProjectPage,
    // The build writes gzip siblings only for a corpus it owns, so analytics lists
    // them from this one decision instead of re-deriving it.
    buildGzipsCorpus:
      state.command !== 'dev' &&
      state.config.corpus.compression.gzip &&
      !runtimeOwnsCorpus(state.hasOnDemandProjectPage, state.localeSnapshot),
    // A dynamic route has no concrete pathname, so it never reaches staticPaths
    // and a live corpus would silently omit its getStaticPaths() results. Without
    // one, both answers agree and declining would only cost a working response.
    dynamicPagesUnreachable: state.hasDynamicProjectPage,
    staticPaths: [...state.runtimePagePaths],
    projectPaths: [...new Set([...state.runtimeProjectPaths, ...state.runtimePublicPaths])],
    projectPatterns: state.runtimeProjectPatterns,
    routePatterns: state.pageRoutePatterns,
    standaloneSources: {},
    pluginManifest: state.pluginDispatcher?.runtimeManifest ?? { version: 1, plugins: [] },
  };
}

/**
 * @param {IntegrationState} state
 * The development server's own listening address, as Astro reported it at
 * startup. Never derived from a request header, and never present outside
 * `astro dev`.
 * @returns {{ origin: string; nonce: string } | null}
 */
export function devLoopbackConfig(state) {
  return state.astroLifecycleCommand === 'dev' ? state.devLoopback : null;
}

/**
 * @param {IntegrationState} state
 * @returns {import('../serving/build/virtual-plugin.js').DynamicRouteModuleConfig | null}
 */
export function dynamicRouteModuleConfig(state) {
  if (
    state.astroLifecycleCommand !== 'dev' ||
    !state.config ||
    state.config.pages.devDynamicDiscovery === false
  ) {
    return null;
  }
  if (state.config.pages.devDynamicDiscovery === 'hot') {
    const relativePagesDir =
      state.projectRoot && state.pagesDir ? relative(state.projectRoot, state.pagesDir) : '..';
    const safeRelative =
      relativePagesDir &&
      !isAbsolute(relativePagesDir) &&
      relativePagesDir !== '..' &&
      !/^\.\.(?:[\\/]|$)/.test(relativePagesDir);
    return {
      mode: 'hot',
      routes: [],
      projectRoot: state.projectRoot,
      // Hot discovery owns this warning: only the loader sees routes that appear
      // after the last astro:routes:resolved, and a single owner keeps the
      // message from being emitted twice when the two orders interleave.
      warnOnDemand: state.config.pages.catalogs.length === 0,
      ...(safeRelative ? { pagesGlob: `/${escapeViteGlobPath(relativePagesDir)}/**/*` } : {}),
    };
  }
  return {
    mode: 'startup',
    routes: state.initialDynamicRoutes.map((route) => ({
      ...route,
      specifier: resolveRouteEntrypoint(route.entrypoint, state.projectRoot),
    })),
  };
}

/**
 * The fifth lifecycle hook, and the only reason for it: Astro reports the
 * development server's bound address here, which is the one destination
 * the development loopback fallback is allowed to use.
 * @param {IntegrationState} state
 * @param {import('astro').HookParameters<'astro:server:start'>} args
 */
export function onServerStart(state, { address }) {
  if (state.astroLifecycleCommand !== 'dev' || !address) {
    state.devLoopback = null;
    return;
  }
  state.devLoopback = { origin: loopbackOrigin(address), nonce: randomUUID() };
}
