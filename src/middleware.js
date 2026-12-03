// @ts-check
import {
  RUNTIME,
  RUNTIME_CATALOG_LOADERS,
  RUNTIME_CORPUS_TOKENIZER_LOADER,
  RUNTIME_DEV_LOOPBACK_SOURCE,
  RUNTIME_DYNAMIC_ROUTE_SOURCE,
  RUNTIME_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS,
} from './serving/runtime-config.js';
import { mdPathnameFor, pagePathForMdPath, basePrefix } from './page/page-model.js';
import { inspectRootPathname, isIncluded, normalizePath } from './shared/match.js';
import { exactPathnameIdentity, matchesExactPathname } from './output/artifact-path.js';
import { extractPageMeta } from './page/page-meta.js';
import { COLLECT_FLAG, stripMarkersFromHtml } from './page/page-marker.js';
import { stripAeoHeadMarkers } from './semantic/head.js';
import { withMarkdownAlternateLink } from './markdown/alternate-link.js';
import { prefersMarkdown } from './shared/http/negotiate.js';
import {
  cancelResponseBody,
  etagFor,
  MARKDOWN_CONTENT_TYPE,
  inheritedRepresentationHeaders,
  isHtmlResponse,
  isIdentityEncoded,
  isNotModified,
  isNullBodyStatus,
  isUtf8HtmlResponse,
  responseBodyForbidden,
  stripRepresentationMetadata,
  textResponse,
  transformedHtmlContentType,
} from './shared/http/respond.js';
import {
  artifactFor,
  buildRuntimePageInventory,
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
} from './serving/serve.js';
import { RuntimeDynamicRouteDiscoveryError } from './serving/dynamic-routes.js';
import {
  companionRewriteWarning,
  createFetchFailureSink,
  isForbiddenPrerenderedRewriteError,
  isNoMatchingStaticPathError,
  warnDevCompanionRewriteFailure,
  warnDevCorpusRewriteFailure,
} from './serving/rewrite-diagnostics.js';
import {
  createRuntimePluginPageHandles,
  runtimePluginArtifactFor,
  serveRuntimePluginArtifact,
} from './plugins/runtime/runtime-plugins.js';

const DEV_NOTE = '<!-- astro-aeo development preview -->';
// Paths currently being re-requested over the development loopback. Astro blanks
// request headers for prerendered routes, so the loopback request cannot carry a
// marker of its own and the path is the only signal available. The window is one
// serial fetch wide, and a concurrent visitor to the same path would at worst see
// the page's own marker comment.
/** @type {Set<string>} */
const LOOPBACK_COLLECT_PATHS = new Set();
/** @type {Promise<{ fetchHtml: (target: string) => Promise<import('./serving/serve.js').HtmlLoad | null> } | null> | null} */
let loopbackTransport = null;
const INTERNAL_REQUEST_HEADER = 'x-astro-aeo-internal';
const INTERNAL_PURPOSE_HEADER = 'x-astro-aeo-internal-purpose';
const CORPUS_PURPOSE = 'corpus';
// The probe can only observe the request state's shape, never the installed Astro
// version, so this must not assert which version the caller is running.
const UNRECOGNIZED_CORPUS_STATE =
  'astro-aeo: the Astro request state was not recognized, so request-time corpora cannot render ' +
  'each page in a disposable state. Astro 6.0-6.2 does not expose one and should use ' +
  'build output; on Astro 6.3 or newer this is an astro-aeo compatibility gap.\n';
/** @type {WeakMap<object, { collect: boolean; corpus: boolean }>} */
const INTERNAL_REWRITES = new WeakMap();
const ASTRO_FETCH_STATE = Symbol.for('astro.fetchState');
const ASTRO_6_LEGACY_PIPELINE = Symbol.for('astro.pipeline');

/** Collection exclusions shared only with the enabled generated wrapper.
 * @param {import('astro').APIContext} context
 */
export function isInternalAeoRequest(context) {
  return INTERNAL_REWRITES.has(context.locals) || context.locals[COLLECT_FLAG] === true ||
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
      requestHeadersAvailable,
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

/**
 * Enumerated, zero-argument handles are the only page access runtime plugins
 * receive. Reads use anonymous disposable request state and cannot choose a
 * target, forward caller credentials, or expose source and HTML payloads.
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 */
async function runtimePluginPageHandles(context, next, dynamicRouteSource) {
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
    excludedPaths: artifactPaths,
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

/** @param {string} pathname @param {string} html */
function isMarkdownEligible(pathname, html) {
  const { config } = RUNTIME;
  if (!isIncluded(pathname, config.pages)) return false;
  const meta = extractPageMeta(html);
  return !meta.isRedirect &&
    !(config.pages.respectNoindex && meta.noindex) &&
    !meta.aeoTokens.has('skip') &&
    !meta.aeoTokens.has('no-dotmd');
}

/** @param {string} pathname @param {string} html */
function isSemanticEligible(pathname, html) {
  const { config } = RUNTIME;
  if (!isIncluded(pathname, config.pages)) return false;
  const meta = extractPageMeta(html);
  return !meta.isRedirect &&
    !(config.pages.respectNoindex && meta.noindex) &&
    !meta.aeoTokens.has('skip');
}

/**
 * @param {string} html
 * @param {Response} source
 * @param {Request} request
 * @param {{ vary: boolean; changed: boolean; requestHeadersAvailable: boolean }} options
 */
async function htmlResponse(html, source, request, options) {
  const headers = new Headers(source.headers);
  if (options.changed) {
    stripRepresentationMetadata(headers);
    headers.set('content-type', transformedHtmlContentType(source));
    const etag = await etagFor(html);
    headers.set('etag', etag);
    if (
      options.requestHeadersAvailable &&
      source.ok &&
      (request.method === 'GET' || request.method === 'HEAD') &&
      isNotModified(request, etag)
    ) {
      cancelResponseBody(source);
      headers.delete('content-type');
      return new Response(null, { status: 304, headers });
    }
  }
  if (options.vary) headers.set('vary', mergeCommaHeader(headers.get('vary'), 'Accept'));
  const forbidden = responseBodyForbidden(request, source.status);
  if (options.changed || forbidden) cancelResponseBody(source);
  const body = forbidden
    ? null
    : options.changed
      ? html
      : source.body;
  return new Response(body, {
    status: source.status,
    statusText: source.statusText,
    headers,
  });
}

/**
 * Redact an explicit AeoHead transport marker from an HTML response that is
 * not eligible for semantic enrichment. Opaque or encoded bytes stay intact.
 * @param {Response} response
 * @param {Request} request
 * @param {boolean} requestHeadersAvailable
 */
async function redactAeoHeadMarkers(response, request, requestHeadersAvailable) {
  if (
    responseBodyForbidden(request, response.status) ||
    !isUtf8HtmlResponse(response) ||
    !isIdentityEncoded(response) ||
    response.status === 206
  ) {
    return response;
  }
  let html;
  try {
    html = await response.clone().text();
  } catch {
    return response;
  }
  const output = stripAeoHeadMarkers(html);
  if (output === html) return response;
  return htmlResponse(output, response, request, {
    vary: false,
    changed: true,
    requestHeadersAvailable,
  });
}

/**
 * Scope the component source marker to a single in-process render. The trusted
 * reentry state lives in a WeakMap keyed by Astro's shared locals object, never
 * in an application-visible request header.
 * @template T
 * @param {import('astro').APIContext} context
 * @param {boolean} collect
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
async function withCollectionFlag(context, collect, run) {
  const locals = /** @type {Record<string, unknown>} */ (context.locals);
  const hadValue = Object.prototype.hasOwnProperty.call(locals, COLLECT_FLAG);
  const previous = locals[COLLECT_FLAG];
  if (collect) locals[COLLECT_FLAG] = true;
  else delete locals[COLLECT_FLAG];
  try {
    return await run();
  } finally {
    if (hadValue) locals[COLLECT_FLAG] = previous;
    else delete locals[COLLECT_FLAG];
  }
}

/** @param {string} pathname @param {string} encodedPathname @returns {boolean} */
function ownedByProject(pathname, encodedPathname) {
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
function isSchemaArtifact(artifact) {
  return artifact === 'schema-graph' || artifact === 'schema-map';
}

/**
 * The semantic graph and XML map are one ownership group. If either configured
 * pathname is blocked by an external route, neither free member may be served.
 * A plugin claim also blocks the group because generated claims collide even
 * when a plugin requests replacement. The actually claimed pathname is still
 * arbitrated separately so it returns the shared generic 500 response.
 */
function runtimeSchemaPairBlocked() {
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
function configuredPathKey(pathname) {
  try {
    return exactPathnameIdentity(pathname).key;
  } catch {
    return null;
  }
}

/**
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @param {{ preserveQuery?: boolean; sanitizeCredentials?: boolean; rewritePathname?: string; collect?: boolean; requestHeadersAvailable?: boolean; failures?: import('./serving/rewrite-diagnostics.js').FetchFailureSink }} [opts]
 * @returns {import('./serving/serve.js').HtmlFetcher}
 */
function htmlFetcher(context, next, opts = {}) {
  const sourceRequest = context.request;
  const origin = context.url.origin;
  const search = context.url.search;
  const outerLocals = snapshotLocals(context.locals);
  // Astro blanks request headers for prerendered routes. Every fetcher that
  // does not explicitly carry caller headers must treat them as unavailable.
  const headersAvailable = opts.requestHeadersAvailable ?? !context.isPrerendered;
  let tail = Promise.resolve();

  /** @param {string} pathname */
  const loadOne = async (pathname) => {
    const sourcePathname = opts.rewritePathname ?? pathname;
    const target = `${basePrefix(RUNTIME.site.base)}${withTrailingSlash(sourcePathname)}${opts.preserveQuery ? search : ''}`;
    const corpus = Boolean(opts.sanitizeCredentials);
    const collect = opts.collect !== false;
    /** @type {{ targetUrl: URL; rewriteTarget: Request } | null} */
    let prepared = null;
    try {
      const targetUrl = new URL(target, origin);
      const headers = corpus || !headersAvailable
        ? new Headers()
        : new Headers(sourceRequest.headers);
      sanitizeSourceHeaders(headers);
      if (corpus) {
        headers.set(INTERNAL_PURPOSE_HEADER, CORPUS_PURPOSE);
      }
      headers.set('cache-control', 'no-store');
      const cacheInit = supportsRequestCacheOption()
        ? /** @type {const} */ ({ cache: 'no-store' })
        : {};
      prepared = {
        targetUrl,
        rewriteTarget: new Request(targetUrl, { method: 'GET', headers, ...cacheInit }),
      };
    } catch (error) {
      opts.failures?.record(sourcePathname, error);
      return null;
    }
    const { targetUrl, rewriteTarget } = prepared;

    if (corpus) {
      // Never run an anonymous corpus render through a shared RenderContext.
      // Astro 6.0-6.2 does not expose the closure-held caller IP,
      // cookies, or session for safe replacement. The public artifact handler
      // fails closed before reaching this defense-in-depth guard.
      //
      // Deliberately outside a catch: renderFreshCorpusState rethrows a
      // construction failure in development, and that must keep reaching the
      // caller instead of being recorded as an ordinary missing page.
      const state = disposableCorpusStateFor(context);
      const before = opts.failures?.count ?? 0;
      const rendered = state
        ? await renderFreshCorpusState(state, rewriteTarget, collect, opts.failures, sourcePathname)
        : null;
      if (rendered !== null) return rendered;
      // Only a rewrite that actually threw earns the fallback. A page that
      // legitimately produced no HTML must stay absent.
      if ((opts.failures?.count ?? 0) === before) return null;
      const loopback = await devLoopbackHtml(`${targetUrl.pathname}${targetUrl.search}`, collect);
      if (loopback !== null) opts.failures?.forgive(before);
      return loopback;
    }

    // Read before the rewrite so a rescue can forgive exactly this page's record.
    const before = opts.failures?.count ?? 0;
    try {
      const state = disposableCorpusStateFor(context);
      const directOuterCookies = state?.cookies;

      const legacyPipeline = legacyPipelineFor(context);
      const restoreRewriteState = await prepareRewriteState(
        context,
        outerLocals,
        Boolean(legacyPipeline && !state),
      );
      let response;
      let restored = false;
      let cleanupInternal = () => {};
      const restore = () => {
        if (restored) return;
        restored = true;
        cleanupInternal();
        restoreRewriteState();
      };
      try {
        const rewriteLocals = context.locals;
        const previous = INTERNAL_REWRITES.get(rewriteLocals);
        INTERNAL_REWRITES.set(rewriteLocals, { collect, corpus });
        cleanupInternal = () => {
          if (previous) INTERNAL_REWRITES.set(rewriteLocals, previous);
          else INTERNAL_REWRITES.delete(rewriteLocals);
        };
        if (legacyPipeline && !state) {
          response = await withCollectionFlag(context, collect, async () => {
            const source = await next(rewriteTarget);
            return isolateInternalResponse(source, rewriteTarget, collect);
          });
        } else {
          response = await context.rewrite(rewriteTarget);
          if (
            directOuterCookies &&
            directOuterCookies !== state.cookies &&
            typeof directOuterCookies.merge === 'function'
          ) {
            directOuterCookies.merge(state.cookies);
          }
        }

        const transformable = isTransformableInternalResponse(response, rewriteTarget);
        if (transformable) {
          const html = await response.text();
          restore();
          return { response, html };
        }
        if (!collect && response.body && !responseBodyForbidden(rewriteTarget, response.status)) {
          const forwarded = restoreAfterBody(response, restore);
          return { response: forwarded, html: null };
        }
        cancelResponseBody(response);
        const settled = bodylessResponse(response);
        restore();
        return { response: settled, html: null };
      } catch (error) {
        // Record every failure, then forgive it once the loopback has taken the
        // request off this path, the same order the corpus branch above uses.
        const forbiddenPrerendered = isForbiddenPrerenderedRewriteError(error);
        opts.failures?.record(sourcePathname, error);
        cancelResponseBody(response);
        restore();
        // A direct `.md` request keeps its caller's credentials, so it must not
        // be answered by an anonymous loopback render in general. Three cases are
        // safe because the render was already anonymous or the target cannot read
        // headers at all: Astro had blanked the request headers, the rewrite failed
        // with the routing bug this fallback exists for, which only
        // `getStaticPaths()` routes produce, or the target route is prerendered,
        // which is exactly what the forbidden rewrite reports.
        //
        // The third case drops nothing, even though this request arrived with its
        // caller's headers. Astro throws the forbidden rewrite only when the target
        // route's own `prerender` is true, and it builds a prerendered render's
        // request with `headers: {}` and an emptied `url.search`. The in-process
        // rewrite this replaces would therefore have rendered anonymously as well,
        // so the loopback is equivalent to it rather than a downgrade from it.
        // `rewrite-diagnostics.test.js` pins both halves against the installed
        // Astro so a release that changes either one fails there.
        if (
          !headersAvailable ||
          isNoMatchingStaticPathError(error) ||
          forbiddenPrerendered
        ) {
          // The loopback URL must be the rewrite target, query included, so a
          // preserved query cannot change meaning between the two paths.
          const loopback = await devLoopbackHtml(
            `${targetUrl.pathname}${targetUrl.search}`,
            collect,
          );
          // Astro forbids an on-demand route from rewriting to a prerendered one,
          // and the injected development fallback routes are on demand, so that
          // error is the ordinary path for a prerendered page's companion rather
          // than a failure worth naming. An unclaimed `.md` reaches it too, because
          // its target resolves to the prerendered 404 route, and that is a missing
          // page owed a bodyless 404 rather than a diagnostic. Neither earns a
          // record once the loopback has had its turn. A loopback that never loaded
          // does, because then every companion of a prerendered page 404s silently
          // with nothing naming the cause.
          const rescued = loopback !== null ||
            (forbiddenPrerendered && (await devLoopbackTransport()) !== null);
          if (rescued) opts.failures?.forgive(before);
          return loopback;
        }
        return null;
      }
    } catch (error) {
      opts.failures?.record(sourcePathname, error);
      return null;
    }
  };

  return (pathname) => {
    const result = tail.then(() => loadOne(pathname));
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

/**
 * The loopback transport, loaded once per process. Separate from the fetch below
 * so a caller can tell a transport that never loaded, an environment problem worth
 * naming, from one that loaded and answered with no HTML, an ordinary missing page.
 *
 * @returns {Promise<any>}
 */
async function devLoopbackTransport() {
  if (RUNTIME.command !== 'dev' || !RUNTIME_DEV_LOOPBACK_SOURCE) return null;
  if (!loopbackTransport) {
    loopbackTransport = Promise.resolve(RUNTIME_DEV_LOOPBACK_SOURCE.load())
      .then((namespace) => (namespace?.LOOPBACK ? namespace : null))
      .catch(() => null);
  }
  return loopbackTransport;
}

/**
 * Re-request one page over the development server's own listening address after
 * its in-process rewrite failed. Reached only from renders that were already
 * anonymous: a corpus render, which strips credentials by design, or a request
 * whose headers Astro has blanked because the route is prerendered. A rewrite
 * carrying real caller credentials is never re-requested this way.
 *
 * @param {string} target base-prefixed pathname, as the middleware will decode it
 * @param {boolean} collect
 * @returns {Promise<import('./serving/serve.js').HtmlLoad | null>}
 */
async function devLoopbackHtml(target, collect) {
  const transport = await devLoopbackTransport();
  if (!transport) return null;
  const key = decodePathname(target);
  if (key !== null && collect) LOOPBACK_COLLECT_PATHS.add(key);
  try {
    return await transport.fetchHtml(target);
  } finally {
    if (key !== null && collect) LOOPBACK_COLLECT_PATHS.delete(key);
  }
}

/**
 * Astro 6.3 and newer expose their request state on the API context. Corpus
 * renders use a disposable instance so private provider, locale, route, and
 * rewrite-counter caches cannot carry caller or page-to-page state.
 * @param {any} outerState
 * @param {Request} request
 * @param {boolean} collect
 * @param {import('./serving/rewrite-diagnostics.js').FetchFailureSink} [failures]
 * @param {string} [sourcePathname]
 * @returns {Promise<Awaited<ReturnType<import('./serving/serve.js').HtmlFetcher>>>}
 */
async function renderFreshCorpusState(outerState, request, collect, failures, sourcePathname) {
  const pathname = sourcePathname ?? new URL(request.url).pathname;
  const pipeline = outerState.pipeline;
  const manifest = outerState.manifest;
  if ((!pipeline && !manifest) || typeof outerState.constructor !== 'function') {
    failures?.record(pathname, new Error(UNRECOGNIZED_CORPUS_STATE.trim()));
    return null;
  }
  const renderOptions = {
    addCookieHeader: false,
    clientAddress: undefined,
    locals: {},
    prerenderedErrorPageFetch: outerState.renderOptions?.prerenderedErrorPageFetch,
    routeData: undefined,
    waitUntil: outerState.renderOptions?.waitUntil,
  };
  let state;
  try {
    state = constructFreshCorpusState(outerState, request, renderOptions);
  } catch (error) {
    // Construction failures for Astro 7.2's public one-argument FetchState must
    // surface in development instead of silently emptying the corpus.
    if (RUNTIME.command === 'dev') throw error;
    failures?.record(pathname, error);
    return null;
  }
  try {
    await provideFreshSession(outerState, state);
    await provideFreshCache(outerState, state);
  } catch (error) {
    failures?.record(pathname, error);
    return null;
  }

  const previous = INTERNAL_REWRITES.get(state.locals);
  INTERNAL_REWRITES.set(state.locals, { collect, corpus: true });
  let response;
  try {
    response = await state.rewrite(request);
  } catch (error) {
    failures?.record(pathname, error);
    return null;
  } finally {
    if (previous) INTERNAL_REWRITES.set(state.locals, previous);
    else INTERNAL_REWRITES.delete(state.locals);
  }

  const transformable = isTransformableInternalResponse(response, request);
  if (transformable) {
    try {
      return { response, html: await response.text() };
    } catch (error) {
      failures?.record(pathname, error);
      cancelResponseBody(response);
      return null;
    }
  }
  cancelResponseBody(response);
  return { response: bodylessResponse(response), html: null };
}

/**
 * Astro 6.3-7.1 construct with (pipeline|manifest, request, options[, hooks]).
 * Astro 7.2's public `astro/fetch` and `astro/hono` FetchState subclasses take
 * only the request and bind the ambient manifest inside the constructor.
 * @param {any} outerState
 * @param {Request} request
 * @param {object} renderOptions
 */
function constructFreshCorpusState(outerState, request, renderOptions) {
  const Ctor = outerState.constructor;
  if (isOneArgumentFetchState(Ctor)) {
    return new Ctor(request);
  }
  if (outerState.pipeline) {
    return new Ctor(outerState.pipeline, request, renderOptions);
  }
  return new Ctor(outerState.manifest, request, renderOptions, {
    streaming: outerState.streaming,
    renderError: outerState.renderError,
    logRequest: outerState.logRequest,
  });
}

/** @param {Function} Ctor */
function isOneArgumentFetchState(Ctor) {
  let current = Ctor;
  while (typeof current === 'function' && current !== Function.prototype) {
    if (current.length === 1) return true;
    current = Object.getPrototypeOf(current);
  }
  return false;
}

/** @param {any} outerState @param {any} freshState */
async function provideFreshCache(outerState, freshState) {
  if (typeof outerState.resolve !== 'function' || typeof freshState.provide !== 'function') return;
  const outerCache = outerState.resolve('cache');
  const Cache = outerCache?.constructor;
  if (typeof Cache !== 'function') return;
  let provider;
  if (outerCache.enabled) {
    if (outerState.pipeline) {
      provider = await outerState.pipeline.getCacheProvider?.();
    } else {
      const providerModule = await outerState.manifest?.cacheProvider?.();
      const createProvider = providerModule?.default;
      provider = typeof createProvider === 'function'
        ? await createProvider(outerState.manifest.cacheConfig?.options)
        : undefined;
    }
  } else {
    provider = outerState.pipeline?.logger ?? outerState.logger;
  }
  freshState.provide('cache', { create: () => new Cache(provider) });
}

/**
 * Register a fresh anonymous built-in session when the outer request has one.
 * Resolving the outer provider before constructing the disposable state keeps
 * Astro's cached outer session bound to the caller's own cookie jar.
 * @param {any} outerState
 * @param {any} freshState
 */
async function provideFreshSession(outerState, freshState) {
  const pipeline = outerState.pipeline;
  const manifest = outerState.manifest;
  const config = pipeline?.manifest?.sessionConfig ?? manifest?.sessionConfig;
  if (!config) return;
  if (typeof outerState.resolve !== 'function' || typeof freshState.provide !== 'function') {
    throw new Error('Astro session isolation is unavailable');
  }
  const outerSession = outerState.resolve('session');
  const Session = outerSession?.constructor;
  const driverFactory = pipeline
    ? await pipeline.getSessionDriver?.()
    : (await manifest.sessionDriver?.())?.default;
  if (typeof Session !== 'function' || !driverFactory) {
    throw new Error('Astro session isolation is unavailable');
  }
  freshState.provide('session', {
    create: () => new Session({
      cookies: freshState.cookies,
      config,
      runtimeMode: pipeline?.runtimeMode ?? (RUNTIME.command === 'dev' ? 'development' : 'production'),
      driverFactory,
      mockStorage: null,
      logger: freshState.logger ?? outerState.logger ?? pipeline?.logger,
    }),
  });
}

/**
 * Snapshot an object by descriptor so a direct rewrite can restore the public
 * request context after preserving the application's authentication state.
 * @param {object} locals
 * @returns {Map<PropertyKey, PropertyDescriptor>}
 */
function snapshotLocals(locals) {
  const snapshot = new Map();
  for (const key of Reflect.ownKeys(locals)) {
    const descriptor = Object.getOwnPropertyDescriptor(locals, key);
    if (!descriptor) continue;
    snapshot.set(key, descriptor);
  }
  return snapshot;
}

/** @param {object} locals @param {Map<PropertyKey, PropertyDescriptor>} snapshot */
function restoreLocals(locals, snapshot) {
  for (const key of Reflect.ownKeys(locals)) {
    if (snapshot.has(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(locals, key);
    if (descriptor?.configurable !== false) {
      try { delete locals[key]; } catch {}
    }
  }
  for (const [key, descriptor] of snapshot) {
    try { Object.defineProperty(locals, key, descriptor); } catch {}
  }
}

/**
 * Direct Astro rewrites mutate request state, including their loop counter and
 * route. Snapshot public state so the outer request can finish normally. Corpus
 * renders never use this path: they require a disposable FetchState.
 * @param {import('astro').APIContext} context
 * @param {Map<PropertyKey, PropertyDescriptor>} outerLocals
 * @param {boolean} legacyNext
 * @returns {Promise<() => void>}
 */
async function prepareRewriteState(
  context,
  outerLocals,
  legacyNext,
) {
  const state = /** @type {any} */ (context)[ASTRO_FETCH_STATE];
  const stateSnapshot = state ? snapshotLocals(state) : null;
  const contextSnapshot = legacyNext ? snapshotLocals(context) : null;
  return () => {
    if (state && stateSnapshot) restoreLocals(state, stateSnapshot);
    else restoreLocals(context.locals, outerLocals);
    if (contextSnapshot) restoreLocals(context, contextSnapshot);
  };
}

/**
 * Astro 6.0-6.2 exposes the pipeline through `astro.pipeline`. Astro 6.3 moved
 * to FetchState, which is handled before this compatibility path even though
 * its API context may still retain the symbol.
 * @param {import('astro').APIContext} context
 * @returns {any}
 */
function legacyPipelineFor(context) {
  return /** @type {any} */ (context)[ASTRO_6_LEGACY_PIPELINE];
}

/**
 * The build emitted these bytes and a request-time render would omit every
 * getStaticPaths() result, so answering here would shadow the file with a shorter
 * one. Astro has no removeRoute, so the injected fallback route cannot be withdrawn
 * and declining surfaces as its 404 rather than as a fall through to the deployment's
 * static handler. That is only worth it when the two answers would actually differ.
 * @returns {boolean}
 */
function buildOwnsInventoryArtifact() {
  return Boolean(RUNTIME.buildOwnsCorpora) && Boolean(RUNTIME.dynamicPagesUnreachable);
}

/**
 * Astro 6.3 and newer expose a constructible FetchState. It is the first Astro
 * API that lets a corpus page replace caller-bound private state, including the
 * client address, rather than merely shadowing public APIContext properties.
 * @param {import('astro').APIContext} context
 * @returns {any | null}
 */
function disposableCorpusStateFor(context) {
  const state = /** @type {any} */ (context)[ASTRO_FETCH_STATE];
  return (state?.pipeline || state?.manifest) &&
    typeof state.constructor === 'function' &&
    typeof state.constructor.prototype?.rewrite === 'function'
    ? state
    : null;
}

/** @param {Headers} headers */
function sanitizeSourceHeaders(headers) {
  for (const name of [
    'accept',
    'accept-charset',
    'accept-encoding',
    'accept-language',
    'connection',
    'content-length',
    'content-range',
    'host',
    'if-match',
    'if-modified-since',
    'if-none-match',
    'if-range',
    'if-unmodified-since',
    'range',
    'transfer-encoding',
    INTERNAL_REQUEST_HEADER,
    INTERNAL_PURPOSE_HEADER,
  ]) {
    headers.delete(name);
  }
  headers.set('accept', 'text/html, application/xhtml+xml');
  headers.set('accept-encoding', 'identity');
}

let supportsRequestCache;

/**
 * Workerd rejects the standard Request `cache` initializer. The no-store request
 * header remains authoritative there; other runtimes also receive the Fetch mode.
 * @returns {boolean}
 */
function supportsRequestCacheOption() {
  if (supportsRequestCache !== undefined) return supportsRequestCache;
  try {
    supportsRequestCache =
      new Request('https://astro-aeo.invalid/', { cache: 'no-store' }).cache === 'no-store';
  } catch {
    supportsRequestCache = false;
  }
  return supportsRequestCache;
}

/**
 * @param {string} pathname
 * @returns {string}
 */
function withTrailingSlash(pathname) {
  if (pathname === '/') return '/';
  if (RUNTIME.site.trailingSlash === 'never' || pathname.endsWith('/')) return pathname;
  return `${pathname}/`;
}

/**
 * @param {string | null} pagePath
 * @param {import('astro').APIContext} context
 * @returns {Record<string, string>}
 */
function canonicalLink(pagePath, context) {
  if (pagePath === null) return {};
  const origin = RUNTIME.site.siteUrl || context.url.origin;
  return { link: `<${origin}${basePrefix(RUNTIME.site.base)}${withTrailingSlash(pagePath)}>; rel="canonical"` };
}

/**
 * @param {Response | null | undefined} source
 * @param {string | null} pagePath
 * @param {import('astro').APIContext} context
 * @param {boolean} negotiated
 * @returns {Headers}
 */
function representationHeaders(source, pagePath, context, negotiated) {
  const headers = inheritedRepresentationHeaders(source ?? undefined);
  // Successful representations only, as in the edge helpers: an error page
  // keeps the project's own policy, so a long-lived value cannot cache it.
  if (RUNTIME.config.markdown.cacheControl !== undefined && (source?.ok || source?.status === 304)) {
    headers.set('cache-control', RUNTIME.config.markdown.cacheControl);
  }
  stripInternalHeaders(headers);
  const generatedLink = canonicalLink(pagePath, context).link;
  const existingLink = source?.headers.get('link');
  if (existingLink && /\brel\s*=\s*["']?canonical\b/i.test(existingLink)) {
    headers.set('link', existingLink);
  } else if (existingLink && generatedLink) {
    headers.set('link', `${existingLink}, ${generatedLink}`);
  } else if (generatedLink) {
    headers.set('link', generatedLink);
  }
  const vary = source?.headers.get('vary');
  if (negotiated) headers.set('vary', mergeCommaHeader(vary, 'Accept'));
  return headers;
}

/** @param {string | null} existing @param {string} value @returns {string} */
function mergeCommaHeader(existing, value) {
  const values = (existing ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (values.includes('*')) return '*';
  if (!values.some((part) => part.toLowerCase() === value.toLowerCase())) values.push(value);
  return values.join(', ');
}

/**
 * @param {Response} source
 * @param {{ request: Request; origin: string; search: string }} original
 * @param {string} sourcePagePath
 * @returns {Response}
 */
function forwardSourceResponse(source, original, sourcePagePath) {
  const headers = new Headers(source.headers);
  stripInternalHeaders(headers);
  const location = headers.get('location');
  if (location && source.status >= 300 && source.status < 400) {
    try {
      const sourceUrl = new URL(
        `${basePrefix(RUNTIME.site.base)}${withTrailingSlash(sourcePagePath)}${original.search}`,
        original.origin,
      );
      const target = new URL(location, sourceUrl);
      if (target.origin === original.origin) {
        const decoded = decodePathname(target.pathname);
        if (decoded !== null) {
          const encodedPrefix = basePrefix(RUNTIME.site.base);
          const prefix = inspectRootPathname(encodedPrefix)?.decoded ?? encodedPrefix;
          const insideBase = !prefix || decoded === prefix || decoded.startsWith(`${prefix}/`);
          if (insideBase) {
            const pagePath = normalizePath(stripBase(decoded, RUNTIME.site.base));
            const encoded = encodePathname(pagePath);
            if (pagePathForMdPath(pagePath) === null) {
              target.pathname = `${encodedPrefix}${mdPathnameFor(normalizePath(encoded))}`;
            }
            headers.set('location', `${target.pathname}${target.search}${target.hash}`);
          }
        }
      }
    } catch {}
  }
  const bodyForbidden = responseBodyForbidden(original.request, source.status);
  if (bodyForbidden) cancelResponseBody(source);
  return new Response(bodyForbidden ? null : source.body, {
    status: source.status,
    statusText: source.statusText,
    headers,
  });
}

/**
 * Marker-bearing corpus source responses are internal implementation details.
 * Keep them out of shared caches even when the application response was cacheable.
 * @param {Response} response
 * @param {Request} request
 * @returns {Response}
 */
async function isolateCorpusResponse(response, request) {
  const headers = new Headers(response.headers);
  stripInternalHeaders(headers);
  headers.set('cache-control', 'private, no-store');
  headers.set('vary', mergeCommaHeader(headers.get('vary'), INTERNAL_PURPOSE_HEADER));
  const body = isTransformableInternalResponse(response, request)
    ? await bufferedInternalBody(response, request)
    : null;
  if (body === null) cancelResponseBody(response);
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Remove the private request channel from the response without changing its
 * representation or cache policy.
 * @param {Response} response
 * @param {Request} request
 * @param {boolean} collect
 * @returns {Response}
 */
async function isolateInternalResponse(response, request, collect) {
  const headers = new Headers(response.headers);
  stripInternalHeaders(headers);
  const transformable = isTransformableInternalResponse(response, request);
  const body = transformable
    ? await bufferedInternalBody(response, request)
    : collect
      ? null
      : responseBodyForbidden(request, response.status)
        ? null
        : response.body;
  if ((!transformable && collect) || responseBodyForbidden(request, response.status)) {
    cancelResponseBody(response);
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Consume lazy application streams while collection and corpus isolation are
 * still active. The reconstructed response preserves the exact bytes.
 * @param {Response} response
 * @param {Request} request
 * @returns {Promise<ArrayBuffer | null>}
 */
async function bufferedInternalBody(response, request) {
  if (responseBodyForbidden(request, response.status) || !response.body) return null;
  return response.arrayBuffer();
}

/** @param {Response} response @param {Request} request @returns {boolean} */
function isTransformableInternalResponse(response, request) {
  return !responseBodyForbidden(request, response.status) &&
    isUtf8HtmlResponse(response) &&
    isIdentityEncoded(response) &&
    response.status !== 206 &&
    !(response.status >= 300 && response.status < 400);
}

/** @param {Response} response @returns {Response} */
function bodylessResponse(response) {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * Keep a rewritten request state alive for an opaque streaming response. The
 * state is restored exactly once when the consumer closes or cancels the body.
 * @param {Response} response
 * @param {() => void} restore
 * @returns {Response}
 */
function restoreAfterBody(response, restore) {
  if (!response.body) {
    restore();
    return response;
  }
  const reader = response.body.getReader();
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    restore();
  };
  const body = new ReadableStream({
    async pull(controller) {
      let settled = false;
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          settled = true;
          controller.close();
        } else {
          controller.enqueue(chunk.value);
        }
      } catch (error) {
        settled = true;
        try { controller.error(error); } catch {}
      } finally {
        if (settled) finish();
      }
    },
    cancel(reason) {
      try { void reader.cancel(reason).catch(() => {}); }
      finally { finish(); }
    },
  });
  try {
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } catch (error) {
    void reader.cancel(error).catch(() => {});
    finish();
    throw error;
  }
}

/** @param {Headers} headers @returns {Headers} */
function stripInternalHeaders(headers) {
  headers.delete(INTERNAL_REQUEST_HEADER);
  headers.delete(INTERNAL_PURPOSE_HEADER);
  return headers;
}

/**
 * @param {string} pathname
 * @returns {string | null} null when the path is not decodable.
 */
function decodePathname(pathname) {
  return inspectRootPathname(pathname, { allowEncodedReserved: true })?.decoded ?? null;
}

/** @param {string} pathname */
function encodePathname(pathname) {
  return encodeURI(pathname).replace(/\?/g, '%3F').replace(/#/g, '%23');
}

/** @param {ReturnType<typeof artifactFor>} artifact */
function isOriginScopedArtifact(artifact) {
  return artifact === 'domain-profile' || artifact === 'llms' || artifact === 'llms-full' || artifact === 'corpus';
}
