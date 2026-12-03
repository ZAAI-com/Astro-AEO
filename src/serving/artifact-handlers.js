// @ts-check
// Request-time artifacts: runtime plugin artifacts and the page handles their
// hooks read.
import {
  RUNTIME,
  RUNTIME_CATALOG_LOADERS,
  RUNTIME_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS,
} from './runtime-config.js';
import { cancelResponseBody, isIdentityEncoded } from '../shared/http/respond.js';
import { buildRuntimePageInventory, pageFromHtml } from './serve.js';
import { createRuntimePluginPageHandles } from '../plugins/runtime/runtime-plugins.js';
import { htmlFetcher } from './html-fetcher.js';
import { configuredPathKey } from './request-facts.js';

/**
 * Enumerated, zero-argument handles are the only page access runtime plugins
 * receive. Reads use anonymous disposable request state and cannot choose a
 * target, forward caller credentials, or expose source and HTML payloads.
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @param {import('./dynamic-routes.js').RuntimeDynamicRouteSource | null} dynamicRouteSource
 */
export async function runtimePluginPageHandles(context, next, dynamicRouteSource) {
  const fetch = htmlFetcher(context, next, { sanitizeCredentials: true });
  const artifactPaths = new Set(
    RUNTIME_PLUGIN_LOADERS.flatMap((loader) =>
      loader.claims.map((claim) => configuredPathKey(claim.pathname)).filter(Boolean),
    ),
  );
  const { targets } = await buildRuntimePageInventory(RUNTIME, {
    catalogLoaders: RUNTIME_CATALOG_LOADERS,
    dynamicRouteSource,
    origin: context.url.origin,
    excludedPaths: /** @type {Set<string>} */ (artifactPaths),
  });
  return createRuntimePluginPageHandles(
    targets.map((target) => ({
      id: target.pathname,
      pathname: target.pathname,
      publicPathname: target.publicPathname,
      descriptor: target.descriptor,
      ...(target.descriptor?.origin ? { origin: target.descriptor.origin } : {}),
      ...(target.descriptor?.locale ? { locale: target.descriptor.locale } : {}),
      ...(target.descriptor?.version ? { version: target.descriptor.version } : {}),
      ...(target.descriptor?.versionGroup ? { versionGroup: target.descriptor.versionGroup } : {}),
      // Catalog metadata is user supplied, so a truthy non-array here would throw out of
      // onRequest rather than degrading the one artifact that asked for it.
      ...(Array.isArray(target.descriptor?.alternates)
        ? { alternates: target.descriptor.alternates.map((alternate) => ({ ...alternate })) }
        : {}),
    })),
    async ({ pathname, publicPathname, descriptor }) => {
      const loaded = await fetch(publicPathname);
      if (
        loaded === null ||
        loaded.html === null ||
        !loaded.response.ok ||
        loaded.response.status === 206 ||
        !isIdentityEncoded(loaded.response)
      ) {
        cancelResponseBody(loaded?.response);
        return null;
      }
      return pageFromHtml(pathname, loaded.html, RUNTIME, {
        descriptor,
        origin: context.url.origin,
        publicPathname,
        rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
        pluginLoaders: RUNTIME_PLUGIN_LOADERS,
      });
    },
  );
}
