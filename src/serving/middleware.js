// @ts-check
import {
  RUNTIME,
  RUNTIME_CATALOG_LOADERS,
  RUNTIME_CORPUS_TOKENIZER_LOADER,
  RUNTIME_DYNAMIC_ROUTE_SOURCE,
  RUNTIME_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS,
} from './runtime-config.js';
import { mdPathnameFor, pagePathForMdPath, basePrefix } from '../page/page-model.js';
import { inspectRootPathname, normalizePath } from '../shared/match.js';
import { matchesExactPathname } from '../output/artifact-path.js';
import { COLLECT_FLAG, stripMarkersFromHtml } from '../page/page-marker.js';
import { stripAeoHeadMarkers } from '../semantic/head.js';
import { withMarkdownAlternateLink } from '../markdown/alternate-link.js';
import { prefersMarkdown } from '../shared/http/negotiate.js';
import {
  cancelResponseBody,
  MARKDOWN_CONTENT_TYPE,
  isHtmlResponse,
  isIdentityEncoded,
  isNullBodyStatus,
  isUtf8HtmlResponse,
  textResponse,
} from '../shared/http/respond.js';
import {
  artifactFor,
  catalogRuntimePath,
  enrichRuntimePageGraph,
  pageFromHtml,
  renderStandaloneArtifact,
  runtimeArtifactOrigin,
  RuntimeCorpusPlanError,
  runtimeCatalogPagesFor,
  pendingRuntimeCatalogRefresh,
  RuntimeCorpusLimitError,
  RuntimeCorpusCollectionError,
  RuntimePageLifecycleError,
  serveCorpusArtifact,
  serveMarkdown,
  serveSchemaCorpus,
  stripBase,
} from './serve.js';
import { RuntimeDynamicRouteDiscoveryError } from './dynamic-routes.js';
import {
  companionRewriteWarning,
  createFetchFailureSink,
  warnDevCompanionRewriteFailure,
  warnDevCorpusRewriteFailure,
} from './rewrite-diagnostics.js';
import {
  runtimePluginArtifactFor,
  serveRuntimePluginArtifact,
} from '../plugins/runtime/runtime-plugins.js';
import {
  decodePathname,
  encodePathname,
  INTERNAL_REWRITES,
  LOOPBACK_COLLECT_PATHS,
  withCollectionFlag,
} from './internal-state.js';
import {
  bufferedInternalBody,
  isolateCorpusResponse,
  isolateInternalResponse,
} from './response-isolation.js';
import { disposableCorpusStateFor, UNRECOGNIZED_CORPUS_STATE } from './fresh-state.js';
import { htmlFetcher } from './html-fetcher.js';
import {
  forwardSourceResponse,
  htmlResponse,
  isMarkdownEligible,
  isSemanticEligible,
  redactAeoHeadMarkers,
  representationHeaders,
} from './html-response.js';
import {
  buildOwnsInventoryArtifact,
  isOriginScopedArtifact,
  isSchemaArtifact,
  ownedByProject,
  runtimeSchemaPairBlocked,
} from './request-facts.js';
import { runtimePluginPageHandles } from './artifact-handlers.js';

const DEV_NOTE = '<!-- astro-aeo development preview -->';

/** Collection exclusions shared only with the enabled generated wrapper.
 * @param {import('astro').APIContext} context
 */
export function isInternalAeoRequest(context) {
  return INTERNAL_REWRITES.has(context.locals) || /** @type {Record<string, unknown>} */ (context.locals)[COLLECT_FLAG] === true ||
    (RUNTIME.command === 'dev' && LOOPBACK_COLLECT_PATHS.has(decodePathname(context.url.pathname) ?? ''));
}

/**
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @returns {Promise<Response>}
 */
export const onRequest = async (context, next) => {
  try {
    return await handleRequest(context, next);
  } finally {
    keepCatalogRefreshAlive(context);
  }
};

/**
 * A revalidating catalog refreshes in the background while this request is
 * answered from the last inventory. Cloudflare Workers cancel whatever a finished
 * request left running, so without `waitUntil` the refresh never settles and the
 * stale inventory stays for the life of the isolate. Other runtimes keep the
 * process alive and need nothing. Only `locals.cfContext` is read: the adapter's
 * removed `locals.runtime` throws when touched.
 * @param {import('astro').APIContext} context
 */
function keepCatalogRefreshAlive(context) {
  const pending = pendingRuntimeCatalogRefresh(RUNTIME);
  if (!pending) return;
  const cfContext = /** @type {{ cfContext?: { waitUntil?: unknown } } | undefined} */ (context.locals)?.cfContext;
  const waitUntil = cfContext?.waitUntil;
  if (typeof waitUntil !== 'function') return;
  try {
    waitUntil.call(cfContext, pending);
  } catch {
    // A platform that refuses the promise leaves the refresh as it was.
  }
}

/**
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @returns {Promise<Response>}
 */
async function handleRequest(context, next) {
  if (RUNTIME.command === 'build' && context.isPrerendered) {
    return withCollectionFlag(context, true, async () => {
      const response = await next();
      const body = await bufferedInternalBody(response, context.request);
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    });
  }

  const internal = INTERNAL_REWRITES.get(context.locals);
  if (internal) {
    return withCollectionFlag(context, internal.collect, async () => {
      const response = await next();
      return internal.corpus
        ? isolateCorpusResponse(response, context.request)
        : isolateInternalResponse(response, context.request, internal.collect);
    });
  }

  const requestHeadersAvailable = !context.isPrerendered;
  const method = context.request.method;
  if (method !== 'GET' && method !== 'HEAD') {
    return redactAeoHeadMarkers(await next(), context.request, requestHeadersAvailable);
  }
  const originalRequest = context.request;
  const originalOrigin = context.url.origin;
  const originalSearch = context.url.search;

  const decoded = decodePathname(context.url.pathname);
  if (decoded === null) return new Response(null, { status: 400 });
  const configuredBasePath = basePrefix(RUNTIME.site.base);
  const configuredBase = inspectRootPathname(configuredBasePath)?.decoded ?? configuredBasePath;
  if (
    configuredBase &&
    decoded !== configuredBase &&
    !decoded.startsWith(`${configuredBase}/`)
  ) {
    return redactAeoHeadMarkers(await next(), context.request, requestHeadersAvailable);
  }
  if (RUNTIME.command === 'dev' && LOOPBACK_COLLECT_PATHS.has(decoded)) {
    // A development loopback re-request for a page whose in-process rewrite
    // failed. Render it with collection on so page markers behave exactly as
    // they do for an internal corpus render.
    return withCollectionFlag(context, true, () => next());
  }
  const pathname = stripBase(decoded, RUNTIME.site.base);
  const encodedPathname = encodePathname(pathname);

  const servedRequestPath = normalizePath(decoded);
  const coreReplacementAuthorized = RUNTIME.config.artifacts.replace.some((configured) =>
    matchesExactPathname(servedRequestPath, configured));
  const projectOwned = ownedByProject(pathname, encodedPathname);
  const mdPagePath = pagePathForMdPath(pathname);
  const encodedMdPagePath = pagePathForMdPath(encodedPathname) ??
    (mdPagePath === null ? null : encodeURI(mdPagePath));
  const companionAvailable = RUNTIME.config.markdown.enabled &&
    mdPagePath !== null &&
    (!projectOwned || coreReplacementAuthorized);
  // One sink per request. Every fetcher below records into it, so a failed
  // internal rewrite can be named instead of silently shortening the corpus.
  const fetchFailures = createFetchFailureSink();
  /** @type {ReturnType<typeof serveMarkdown> | undefined} */
  let markdownResolution;
  /** @param {boolean} [failClosed] */
  const resolveMarkdownCompanion = (failClosed = false) => {
    if (!markdownResolution) {
      const rewritePathname = encodedMdPagePath ?? mdPagePath ?? '/';
      const probe = htmlFetcher(context, next, {
        preserveQuery: true,
        rewritePathname,
        collect: false,
        requestHeadersAvailable,
        failures: fetchFailures,
      });
      const collected = htmlFetcher(context, next, {
        preserveQuery: true,
        rewritePathname,
        requestHeadersAvailable,
        failures: fetchFailures,
      });
      /** @param {string} sourcePathname */
      const fetcher = async (sourcePathname) => {
        const safe = await probe(sourcePathname);
        if (safe === null || safe.html === null || !safe.response.ok) return safe;
        const authored = await collected(sourcePathname);
        if (authored !== null && authored.html !== null) return authored;
        cancelResponseBody(authored?.response);
        return safe;
      };
      markdownResolution = serveMarkdown(pathname, RUNTIME, fetcher, {
        catalogLoaders: RUNTIME_CATALOG_LOADERS,
        rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
        pluginLoaders: RUNTIME_PLUGIN_LOADERS,
        origin: context.url.origin,
        publicPathname: encodedMdPagePath ?? mdPagePath ?? '/',
        failOnPluginIsolation: failClosed,
        requireSuccessfulSource: failClosed,
      });
    }
    return markdownResolution;
  };
  // A configured core generator remains a generated claimant even when an
  // external route blocks it. A plugin claiming that same pathname must still
  // collide instead of becoming an implicit replacement.
  const requestedArtifact = artifactFor(pathname, RUNTIME.config);
  const activeArtifactOrigin = runtimeArtifactOrigin(RUNTIME, context.url.origin);
  const configuredArtifact = isOriginScopedArtifact(requestedArtifact) && !activeArtifactOrigin
    ? null
    : requestedArtifact;
  const schemaPairBlocked = isSchemaArtifact(configuredArtifact) && runtimeSchemaPairBlocked();
  const artifact = (projectOwned && !coreReplacementAuthorized) || schemaPairBlocked
    ? null
    : configuredArtifact;
  let pluginTarget = runtimePluginArtifactFor(pathname, RUNTIME_PLUGIN_LOADERS, {
    projectOwned,
    coreOwned: Boolean(configuredArtifact),
  });
  if (pluginTarget && !pluginTarget.conflict && companionAvailable) {
    let companion;
    try {
      companion = await resolveMarkdownCompanion(true);
    } catch (error) {
      if (!(error instanceof RuntimePageLifecycleError)) throw error;
      pluginTarget = runtimePluginArtifactFor(pathname, RUNTIME_PLUGIN_LOADERS, {
        projectOwned,
        coreOwned: true,
      });
    }
    if (companion?.body !== null && companion?.source?.ok) {
      pluginTarget = runtimePluginArtifactFor(pathname, RUNTIME_PLUGIN_LOADERS, {
        projectOwned,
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
        requestHeadersAvailable,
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
        requestHeadersAvailable,
        status: error instanceof RuntimeCorpusLimitError ? 503 : 500,
        headers: { 'cache-control': 'no-store' },
      });
    }
  }
  if (artifact === 'robots' || artifact === 'domain-profile') {
    const { body, contentType } = renderStandaloneArtifact(artifact, RUNTIME, {
      sitemapAvailable: RUNTIME.sitemapAvailable,
      origin: context.url.origin,
    });
    return textResponse({ body, contentType, request: context.request, requestHeadersAvailable });
  }
  if (artifact === 'schema-graph' || artifact === 'schema-map') {
    if (buildOwnsInventoryArtifact()) {
      return redactAeoHeadMarkers(await next(), context.request, requestHeadersAvailable);
    }
    if (!disposableCorpusStateFor(context)) {
      return textResponse({
        body: UNRECOGNIZED_CORPUS_STATE,
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable,
        status: 503,
        headers: { 'cache-control': 'no-store' },
      });
    }
    try {
      const { body, contentType } = await serveSchemaCorpus(
        artifact,
        RUNTIME,
        htmlFetcher(context, next, { sanitizeCredentials: true, failures: fetchFailures }),
        {
          catalogLoaders: RUNTIME_CATALOG_LOADERS,
          dynamicRouteSource: RUNTIME_DYNAMIC_ROUTE_SOURCE,
          rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
          pluginLoaders: RUNTIME_PLUGIN_LOADERS,
          origin: context.url.origin,
        },
      );
      if (RUNTIME.command !== 'dev' && fetchFailures.count) throw new RuntimeCorpusCollectionError();
      warnDevCorpusRewriteFailure(fetchFailures, RUNTIME.command);
      return textResponse({ body, contentType, request: context.request, requestHeadersAvailable });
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
        requestHeadersAvailable,
        status: limited || incomplete ? 503 : 500,
        headers: { 'cache-control': 'no-store' },
      });
    }
  }
  if (artifact === 'llms' || artifact === 'llms-full' || artifact === 'corpus') {
    if (buildOwnsInventoryArtifact()) {
      return redactAeoHeadMarkers(await next(), context.request, requestHeadersAvailable);
    }
    if (!disposableCorpusStateFor(context)) {
      return textResponse({
        body: UNRECOGNIZED_CORPUS_STATE,
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable,
        status: 503,
        headers: { 'cache-control': 'no-store' },
      });
    }
    try {
      const planned = await serveCorpusArtifact(pathname, RUNTIME, htmlFetcher(context, next, { sanitizeCredentials: true, failures: fetchFailures }), {
        note: RUNTIME.command === 'dev' ? DEV_NOTE : undefined,
        concurrency: 1,
        catalogLoaders: RUNTIME_CATALOG_LOADERS,
        dynamicRouteSource: RUNTIME_DYNAMIC_ROUTE_SOURCE,
        rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
        pluginLoaders: RUNTIME_PLUGIN_LOADERS,
        tokenizerLoader: RUNTIME_CORPUS_TOKENIZER_LOADER,
        origin: activeArtifactOrigin ?? context.url.origin,
      });
      if (RUNTIME.command !== 'dev' && fetchFailures.count) throw new RuntimeCorpusCollectionError();
      warnDevCorpusRewriteFailure(fetchFailures, RUNTIME.command);
      if (!planned) {
        return redactAeoHeadMarkers(await next(), context.request, requestHeadersAvailable);
      }
      return textResponse({
        body: planned.body,
        contentType: planned.contentType,
        request: context.request,
        requestHeadersAvailable,
      });
    } catch (error) {
      const limited = error instanceof RuntimeCorpusLimitError;
      const incomplete = error instanceof RuntimeCorpusCollectionError;
      const invalid = error instanceof RuntimeCorpusPlanError;
      const discovery = error instanceof RuntimeDynamicRouteDiscoveryError;
      if (!limited && !incomplete && !invalid && !discovery) throw error;
      return textResponse({
        body: limited || discovery
          ? `${error.message}\n`
          : 'astro-aeo: the corpus is temporarily unavailable.\n',
        contentType: 'text/plain; charset=utf-8',
        request: context.request,
        requestHeadersAvailable,
        status: limited || incomplete ? 503 : 500,
        headers: { 'cache-control': 'no-store' },
      });
    }
  }

  if (companionAvailable) {
    const { body, source } = await resolveMarkdownCompanion();
    if (body === null) {
      if (
        source &&
        source.status !== 206 &&
        (isNullBodyStatus(source.status) ||
          !isHtmlResponse(source) ||
          (source.status >= 300 && source.status < 400))
      ) {
        return forwardSourceResponse(source, {
          request: originalRequest,
          origin: originalOrigin,
          search: originalSearch,
        }, encodedMdPagePath ?? mdPagePath);
      }
      cancelResponseBody(source);
      const status = source && !source.ok ? source.status : 404;
      // A companion that 404s because an internal rewrite threw is a bug the
      // developer cannot see. Name it in the terminal, and in development
      // answer with the reason rather than an empty body. Production keeps the
      // bare response.
      if (RUNTIME.command === 'dev' && source === null && fetchFailures.count > 0) {
        const pagePath = encodedMdPagePath ?? mdPagePath ?? pathname;
        warnDevCompanionRewriteFailure(pagePath, fetchFailures, RUNTIME.command);
        return textResponse({
          body: `${companionRewriteWarning(pagePath, fetchFailures)}\n`,
          contentType: 'text/plain; charset=utf-8',
          request: context.request,
          requestHeadersAvailable,
          status,
          headers: { 'cache-control': 'no-store' },
        });
      }
      return new Response(null, { status });
    }
    return textResponse({
      body,
      contentType: MARKDOWN_CONTENT_TYPE,
      request: context.request,
      requestHeadersAvailable,
      status: source?.status ?? 200,
      headers: representationHeaders(source, encodedMdPagePath ?? mdPagePath, context, false),
    });
  }

  const negotiation = RUNTIME.config.markdown.enabled
    ? RUNTIME.config.markdown.negotiation
    : 'off';
  const wantsMarkdown = requestHeadersAvailable &&
    negotiation !== 'off' &&
    prefersMarkdown(context.request.headers.get('accept'));
  const pagePath = normalizePath(pathname);
  const encodedPagePath = normalizePath(encodedPathname);
  const response = await next();
  const conditionalRetry = requestHeadersAvailable && response.status === 304;
  if (isNullBodyStatus(response.status) && !conditionalRetry) return response;
  if (!conditionalRetry) {
    if (!isHtmlResponse(response)) return response;
    if (!isUtf8HtmlResponse(response) || !isIdentityEncoded(response) || response.status === 206) {
      return response;
    }
    if (response.status >= 300 && response.status < 400) {
      return redactAeoHeadMarkers(response, context.request, requestHeadersAvailable);
    }
    if (!response.ok) {
      return redactAeoHeadMarkers(response, context.request, requestHeadersAvailable);
    }
  }

  let decisionResponse = response;
  let html;
  if (conditionalRetry || method === 'HEAD') {
    const probe = await htmlFetcher(context, next, {
      preserveQuery: true,
      rewritePathname: encodedPagePath,
      collect: false,
      requestHeadersAvailable,
    })(encodedPagePath);
    if (probe === null || probe.html === null || !probe.response.ok) {
      cancelResponseBody(probe?.response);
      return response;
    }
    decisionResponse = probe.response;
    html = probe.html;
  } else {
    html = await response.clone().text();
  }
  const cleanHtml = stripMarkersFromHtml(html);
  const semanticEligible = isSemanticEligible(pagePath, cleanHtml);
  const catalogDescriptors = semanticEligible
    ? await runtimeCatalogPagesFor(RUNTIME_CATALOG_LOADERS, RUNTIME, context.url.origin)
    : [];
  const descriptor = catalogDescriptors.find(
    (candidate) => catalogRuntimePath(candidate.pathname).canonical === pagePath,
  );
  const eligible = RUNTIME.config.markdown.enabled &&
    isMarkdownEligible(pagePath, cleanHtml) &&
    descriptor?.directives?.generateMarkdown !== false;
  const vary = requestHeadersAvailable && negotiation !== 'off';

  if (wantsMarkdown && eligible && negotiation === 'redirect') {
    const headers = representationHeaders(decisionResponse, encodedPagePath, context, true);
    // The configured Markdown policy describes the companion body, not this
    // redirect, which keeps the page's own Cache-Control.
    const pagePolicy = decisionResponse?.headers.get('cache-control');
    if (pagePolicy) headers.set('cache-control', pagePolicy);
    else headers.delete('cache-control');
    headers.set(
      'location',
      `${basePrefix(RUNTIME.site.base)}${mdPathnameFor(encodedPagePath)}${context.url.search}`,
    );
    cancelResponseBody(response);
    return new Response(null, {
      status: 303,
      headers,
    });
  }

  if (wantsMarkdown && eligible) {
    const { body, source } = await serveMarkdown(
      mdPathnameFor(pagePath),
      RUNTIME,
      htmlFetcher(context, next, {
        preserveQuery: true,
        rewritePathname: encodedPagePath,
      }),
      {
        catalogLoaders: RUNTIME_CATALOG_LOADERS,
        rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
        pluginLoaders: RUNTIME_PLUGIN_LOADERS,
        origin: context.url.origin,
        publicPathname: encodedPagePath,
      },
    );
    if (body !== null && source?.ok) {
      cancelResponseBody(response);
      return textResponse({
        body,
        contentType: MARKDOWN_CONTENT_TYPE,
        request: context.request,
        requestHeadersAvailable,
        status: source.status,
        headers: representationHeaders(source, encodedPagePath, context, true),
      });
    }
    cancelResponseBody(source);
  }

  const mode = RUNTIME.config.markdown.enabled
    ? RUNTIME.config.markdown.alternateLink
    : 'never';
  const href = `${basePrefix(RUNTIME.site.base)}${mdPathnameFor(encodedPagePath)}`;
  let output = eligible && mode !== 'never'
    ? withMarkdownAlternateLink(cleanHtml, href, mode)
    : cleanHtml;

  if (semanticEligible) {
    try {
      const page = await pageFromHtml(pagePath, cleanHtml, RUNTIME, {
        descriptor,
        origin: context.url.origin,
        publicPathname: encodedPagePath,
        rendererLoaders: RUNTIME_MARKDOWN_RENDERER_LOADERS,
        pluginLoaders: RUNTIME_PLUGIN_LOADERS,
      });
      if (page) {
        output = (await enrichRuntimePageGraph(output, page, RUNTIME, {
          pluginLoaders: RUNTIME_PLUGIN_LOADERS,
          catalogDescriptors,
          allowGlobal: true,
        })).html;
      } else {
        output = stripAeoHeadMarkers(output);
      }
    } catch {
      // Semantic enrichment must never make the application response
      // unavailable. The inert component transport is still always redacted.
      output = stripAeoHeadMarkers(output);
    }
  } else {
    output = stripAeoHeadMarkers(output);
  }

  const changed = output !== html;
  if (conditionalRetry && !changed) return response;
  if (!vary && !changed) return response;
  return htmlResponse(output, conditionalRetry ? decisionResponse : response, context.request, {
    vary,
    changed,
    requestHeadersAvailable,
  });
}
