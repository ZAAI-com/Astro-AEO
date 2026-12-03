// @ts-check
// What a request is, derived from its URL and the runtime configuration: who
// owns the path and which artifact it names.
import { RUNTIME, RUNTIME_PLUGIN_LOADERS } from './runtime-config.js';
import { basePrefix } from '../page/page-model.js';
import { normalizePath } from '../shared/match.js';
import { exactPathnameIdentity, matchesExactPathname } from '../output/artifact-path.js';
import { artifactFor } from './serve.js';

/** @param {string} pathname @param {string} encodedPathname @returns {boolean} */
export function ownedByProject(pathname, encodedPathname) {
  if ((RUNTIME.projectPaths ?? RUNTIME.staticPaths).includes(pathname)) return true;
  return RUNTIME.projectPatterns?.some((pattern) => {
    for (const candidate of pathname === encodedPathname
      ? [pathname]
      : [pathname, encodedPathname]) {
      pattern.lastIndex = 0;
      if (pattern.test(candidate)) {
        pattern.lastIndex = 0;
        return true;
      }
    }
    pattern.lastIndex = 0;
    return false;
  }) ?? false;
}

/** @param {ReturnType<typeof artifactFor>} artifact */
export function isSchemaArtifact(artifact) {
  return artifact === 'schema-graph' || artifact === 'schema-map';
}

/**
 * The semantic graph and XML map are one ownership group. If either configured
 * pathname is blocked by an external route, neither free member may be served.
 * A plugin claim also blocks the group because generated claims collide even
 * when a plugin requests replacement. The actually claimed pathname is still
 * arbitrated separately so it returns the shared generic 500 response.
 */
export function runtimeSchemaPairBlocked() {
  const corpus = RUNTIME.config.schema.corpus;
  if (!corpus.enabled) return false;
  const paths = [corpus.graphPath, corpus.mapPath];

  if (RUNTIME_PLUGIN_LOADERS.some((loader) =>
    loader.claims.some((claim) => paths.some((path) => matchesExactPathname(
      configuredPathKey(path),
      claim.pathname,
    ))))) {
    return true;
  }

  const prefix = basePrefix(RUNTIME.site.base);
  return paths.some((configuredPath) => {
    const decodedPath = configuredPathKey(configuredPath);
    if (decodedPath === null) return true;
    const servedPath = normalizePath(`${prefix}${configuredPath}`);
    if (RUNTIME.config.artifacts.replace.some((replacement) =>
      matchesExactPathname(servedPath, replacement))) return false;
    return ownedByProject(decodedPath, configuredPath);
  });
}

/** @param {unknown} pathname @returns {string | null} */
export function configuredPathKey(pathname) {
  try {
    return exactPathnameIdentity(pathname).key;
  } catch {
    return null;
  }
}

/**
 * The build emitted these bytes and a request-time render would omit every
 * getStaticPaths() result, so answering here would shadow the file with a shorter
 * one. Astro has no removeRoute, so the injected fallback route cannot be withdrawn
 * and declining surfaces as its 404 rather than as a fall through to the deployment's
 * static handler. That is only worth it when the two answers would actually differ.
 * @returns {boolean}
 */
export function buildOwnsInventoryArtifact() {
  return Boolean(RUNTIME.buildOwnsCorpora) && Boolean(RUNTIME.dynamicPagesUnreachable);
}

/** @param {ReturnType<typeof artifactFor>} artifact */
export function isOriginScopedArtifact(artifact) {
  return artifact === 'domain-profile' || artifact === 'llms' || artifact === 'llms-full' || artifact === 'corpus';
}
