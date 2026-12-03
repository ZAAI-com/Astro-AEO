// @ts-check
// Request-time artifacts: runtime plugin artifacts and the page handles their
// hooks read, and the core artifacts a request names.
import {
  RUNTIME,
  RUNTIME_CATALOG_LOADERS,
  RUNTIME_CORPUS_TOKENIZER_LOADER,
  RUNTIME_DYNAMIC_ROUTE_SOURCE,
  RUNTIME_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS,
} from './runtime-config.js';
import { cancelResponseBody, isIdentityEncoded, textResponse } from '../shared/http/respond.js';
import {
  buildRuntimePageInventory,
  pageFromHtml,
  renderStandaloneArtifact,
  RuntimeCorpusPlanError,
  RuntimeCorpusLimitError,
  RuntimeCorpusCollectionError,
  RuntimePageLifecycleError,
  serveCorpusArtifact,
  serveSchemaCorpus,
} from './serve.js';
import { RuntimeDynamicRouteDiscoveryError } from './dynamic-routes.js';
import { warnDevCorpusRewriteFailure } from './rewrite-diagnostics.js';
import {
  createRuntimePluginPageHandles,
  runtimePluginArtifactFor,
  serveRuntimePluginArtifact,
} from '../plugins/runtime/runtime-plugins.js';
import { disposableCorpusStateFor, UNRECOGNIZED_CORPUS_STATE } from './fresh-state.js';
import { htmlFetcher } from './html-fetcher.js';
import { redactAeoHeadMarkers } from './html-response.js';
import { buildOwnsInventoryArtifact, configuredPathKey } from './request-facts.js';

const DEV_NOTE = '<!-- astro-aeo development preview -->';

/**
 * An exact runtime plugin artifact claim. A claim that collides with core
 * output or with an eligible Markdown companion answers the shared failure.
 * @param {import('./request-facts.js').RequestFacts} req
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @returns {Promise<Response | null>}
 */
export async function servePluginTarget(req, context, next) {
  let pluginTarget = runtimePluginArtifactFor(req.pathname, RUNTIME_PLUGIN_LOADERS, {
    projectOwned: req.projectOwned,
    coreOwned: Boolean(req.configuredArtifact),
  });
  if (pluginTarget && !pluginTarget.conflict && req.companionAvailable) {
    let companion;
    try {
      companion = await req.resolveMarkdownCompanion(context, next, true);
    } catch (error) {
      if (!(error instanceof RuntimePageLifecycleError)) throw error;
      pluginTarget = runtimePluginArtifactFor(req.pathname, RUNTIME_PLUGIN_LOADERS, {
        projectOwned: req.projectOwned,
        coreOwned: true,
      });
    }
    if (companion?.body !== null && companion?.source?.ok) {
      pluginTarget = runtimePluginArtifactFor(req.pathname, RUNTIME_PLUGIN_LOADERS, {
        projectOwned: req.projectOwned,
        coreOwned: true,
      });
    }
    cancelResponseBody(companion?.source);
  }
  if (pluginTarget) {
    try {
      const response = await serveRuntimePluginArtifact(
        pluginTarget,
        context.request,
        RUNTIME_PLUGIN_LOADERS,
        pluginTarget.conflict
          ? []
          : await runtimePluginPageHandles(
              context,
              next,
              disposableCorpusStateFor(context) ? RUNTIME_DYNAMIC_ROUTE_SOURCE : null,
            ),
        RUNTIME.command,
        req.requestHeadersAvailable,
      );
      if (response) return response;
    } catch (error) {
      if (
        !(error instanceof RuntimeDynamicRouteDiscoveryError) &&
        !(error instanceof RuntimeCorpusLimitError)
      ) {
        throw error;
      }
      return textResponse({
        body: `${error.message}\n`,
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
        status: error instanceof RuntimeCorpusLimitError ? 503 : 500,
        headers: { 'cache-control': 'no-store' },
      });
    }
  }
  return null;
}

/**
 * A core artifact this request names: robots.txt, the domain profile, the
 * schema corpus or a text corpus, unless the build owns its bytes.
 * @param {import('./request-facts.js').RequestFacts} req
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @returns {Promise<Response | null>}
 */
export async function serveOwnedArtifact(req, context, next) {
  if (req.artifact === 'robots' || req.artifact === 'domain-profile') {
    const { body, contentType } = renderStandaloneArtifact(req.artifact, RUNTIME, {
      sitemapAvailable: RUNTIME.sitemapAvailable,
      origin: context.url.origin,
    });
    return textResponse({
      body,
      contentType,
      request: context.request,
      requestHeadersAvailable: req.requestHeadersAvailable,
    });
  }
  if (req.artifact === 'schema-graph' || req.artifact === 'schema-map') {
    if (buildOwnsInventoryArtifact()) {
      return redactAeoHeadMarkers(await next(), context.request, req.requestHeadersAvailable);
    }
    if (!disposableCorpusStateFor(context)) {
      return textResponse({
        body: UNRECOGNIZED_CORPUS_STATE,
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
        status: 503,
        headers: { 'cache-control': 'no-store' },
      });
    }
    try {
      const { body, contentType } = await serveSchemaCorpus(
        req.artifact,
        RUNTIME,
        htmlFetcher(context, next, { sanitizeCredentials: true, failures: req.fetchFailures }),
        {
          catalogLoaders: RUNTIME_CATALOG_LOADERS,
          dynamicRouteSource: RUNTIME_DYNAMIC_ROUTE_SOURCE,
          rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
          pluginLoaders: RUNTIME_PLUGIN_LOADERS,
          origin: context.url.origin,
        },
      );
      if (RUNTIME.command !== 'dev' && req.fetchFailures.count)
        throw new RuntimeCorpusCollectionError();
      warnDevCorpusRewriteFailure(req.fetchFailures, RUNTIME.command);
      return textResponse({
        body,
        contentType,
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
      });
    } catch (error) {
      const limited = error instanceof RuntimeCorpusLimitError;
      const incomplete = error instanceof RuntimeCorpusCollectionError;
      const discovery = error instanceof RuntimeDynamicRouteDiscoveryError;
      return textResponse({
        body: discovery
          ? `${error.message}\n`
          : limited
            ? `${error.message}\n`
            : 'astro-aeo: the semantic corpus is temporarily unavailable.\n',
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
        status: limited || incomplete ? 503 : 500,
        headers: { 'cache-control': 'no-store' },
      });
    }
  }
  if (req.artifact === 'llms' || req.artifact === 'llms-full' || req.artifact === 'corpus') {
    if (buildOwnsInventoryArtifact()) {
      return redactAeoHeadMarkers(await next(), context.request, req.requestHeadersAvailable);
    }
    if (!disposableCorpusStateFor(context)) {
      return textResponse({
        body: UNRECOGNIZED_CORPUS_STATE,
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
        status: 503,
        headers: { 'cache-control': 'no-store' },
      });
    }
    try {
      const planned = await serveCorpusArtifact(
        req.pathname,
        RUNTIME,
        htmlFetcher(context, next, { sanitizeCredentials: true, failures: req.fetchFailures }),
        {
          note: RUNTIME.command === 'dev' ? DEV_NOTE : undefined,
          concurrency: 1,
          catalogLoaders: RUNTIME_CATALOG_LOADERS,
          dynamicRouteSource: RUNTIME_DYNAMIC_ROUTE_SOURCE,
          rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
          pluginLoaders: RUNTIME_PLUGIN_LOADERS,
          tokenizerLoader: RUNTIME_CORPUS_TOKENIZER_LOADER,
          origin: req.activeArtifactOrigin ?? context.url.origin,
        },
      );
      if (RUNTIME.command !== 'dev' && req.fetchFailures.count)
        throw new RuntimeCorpusCollectionError();
      warnDevCorpusRewriteFailure(req.fetchFailures, RUNTIME.command);
      if (!planned) {
        return redactAeoHeadMarkers(await next(), context.request, req.requestHeadersAvailable);
      }
      return textResponse({
        body: planned.body,
        contentType: planned.contentType,
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
      });
    } catch (error) {
      const limited = error instanceof RuntimeCorpusLimitError;
      const incomplete = error instanceof RuntimeCorpusCollectionError;
      const invalid = error instanceof RuntimeCorpusPlanError;
      const discovery = error instanceof RuntimeDynamicRouteDiscoveryError;
      if (!limited && !incomplete && !invalid && !discovery) throw error;
      return textResponse({
        body:
          limited || discovery
            ? `${error.message}\n`
            : 'astro-aeo: the corpus is temporarily unavailable.\n',
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable: req.requestHeadersAvailable,
        status: limited || incomplete ? 503 : 500,
        headers: { 'cache-control': 'no-store' },
      });
    }
  }
  return null;
}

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
