// @ts-check
// The one request-time page inventory shared by corpora and plugin page handles.
import { isOwnedArtifactPath } from '../owned-artifacts.js';
import { discoverRuntimeDynamicPaths } from '../dynamic-routes.js';
import { RuntimeCorpusLimitError } from './errors.js';
import { runtimeCatalogPagesFor } from './catalogs.js';
import { canonicalRuntimePath, catalogRuntimePath, generatedRuntimePath } from './site.js';

/** @typedef {import('../serve.js').Runtime} Runtime */
/** @typedef {import('../serve.js').RuntimeCatalogLoader} RuntimeCatalogLoader */
/** @typedef {import('../serve.js').RuntimeDynamicRouteSource} RuntimeDynamicRouteSource */
/** @typedef {import('../serve.js').RuntimePageTarget} RuntimePageTarget */

/**
 * Build the one authoritative request-time page inventory used by aggregate
 * corpora and runtime plugin page handles.
 *
 * @param {Runtime} runtime
 * @param {{ catalogLoaders?: RuntimeCatalogLoader[]; dynamicRouteSource?: RuntimeDynamicRouteSource | null; origin?: string; excludedPaths?: Iterable<string> }} [opts]
 * @returns {Promise<{ targets: RuntimePageTarget[]; descriptors: import('../../page.js').PageDescriptor[] }>}
 */
export async function buildRuntimePageInventory(runtime, opts = {}) {
  const automaticPaths = await discoverRuntimeDynamicPaths(runtime, opts.dynamicRouteSource);
  const descriptors = await runtimeCatalogPagesFor(opts.catalogLoaders ?? [], runtime, opts.origin);
  const excluded = new Set(opts.excludedPaths ?? []);
  /** @type {Map<string, RuntimePageTarget>} */
  const pagesByPath = new Map();
  for (const value of runtime.staticPaths) {
    const path = canonicalRuntimePath(value);
    if (isOwnedArtifactPath(path.canonical, runtime.config) || excluded.has(path.canonical))
      continue;
    if (!pagesByPath.has(path.canonical)) {
      pagesByPath.set(path.canonical, {
        pathname: path.canonical,
        publicPathname: path.publicPathname,
      });
    }
  }
  for (const value of automaticPaths) {
    const path = generatedRuntimePath(value);
    if (isOwnedArtifactPath(path.canonical, runtime.config) || excluded.has(path.canonical))
      continue;
    pagesByPath.set(path.canonical, {
      pathname: path.canonical,
      publicPathname: path.publicPathname,
    });
  }
  for (const descriptor of descriptors) {
    const path = catalogRuntimePath(descriptor.pathname);
    if (isOwnedArtifactPath(path.canonical, runtime.config) || excluded.has(path.canonical))
      continue;
    const current = pagesByPath.get(path.canonical);
    pagesByPath.set(path.canonical, {
      pathname: current?.pathname ?? path.canonical,
      publicPathname: path.publicPathname,
      descriptor,
    });
  }
  const targets = [...pagesByPath.values()];
  const maxPages = runtime.config.corpus.runtime.maxPages;
  if (maxPages !== 'unlimited' && targets.length > maxPages) {
    throw new RuntimeCorpusLimitError(targets.length, maxPages);
  }
  return { targets, descriptors };
}
