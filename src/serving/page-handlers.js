// @ts-check
// Page requests: a direct `.md` companion, and content negotiation with
// semantic enrichment for every other page.
import {
  RUNTIME,
  RUNTIME_CATALOG_LOADERS,
  RUNTIME_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS,
} from './runtime-config.js';
import { mdPathnameFor, basePrefix } from '../page/page-model.js';
import { normalizePath } from '../shared/match.js';
import { stripMarkersFromHtml } from '../page/page-marker.js';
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
  catalogRuntimePath,
  enrichRuntimePageGraph,
  pageFromHtml,
  runtimeCatalogPagesFor,
  serveMarkdown,
} from './serve.js';
import { companionRewriteWarning, warnDevCompanionRewriteFailure } from './rewrite-diagnostics.js';
import { htmlFetcher } from './html-fetcher.js';
import {
  forwardSourceResponse,
  htmlResponse,
  isMarkdownEligible,
  isSemanticEligible,
  redactAeoHeadMarkers,
  representationHeaders,
} from './html-response.js';

/**
 * A direct `.md` request for an eligible page, answered from the page itself
 * through an in-process rewrite. It never falls through once available.
 * @param {import('./request-facts.js').RequestFacts} req
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @returns {Promise<Response | null>}
 */
export async function serveCompanion(req, context, next) {
  if (req.companionAvailable) {
    const { body, source } = await req.resolveMarkdownCompanion(context, next);
    if (body === null) {
      if (
        source &&
        source.status !== 206 &&
        (isNullBodyStatus(source.status) ||
          !isHtmlResponse(source) ||
          (source.status >= 300 && source.status < 400))
      ) {
        return forwardSourceResponse(
          source,
          {
            request: req.original.request,
            origin: req.original.origin,
            search: req.original.search,
          },
          /** @type {string} */ (req.encodedMdPagePath ?? req.mdPagePath),
        );
      }
      cancelResponseBody(source);
      const status = source && !source.ok ? source.status : 404;
      // A companion that 404s because an internal rewrite threw is a bug the
      // developer cannot see. Name it in the terminal, and in development
      // answer with the reason rather than an empty body. Production keeps the
      // bare response.
      if (RUNTIME.command === 'dev' && source === null && req.fetchFailures.count > 0) {
        const pagePath = req.encodedMdPagePath ?? req.mdPagePath ?? req.pathname;
        warnDevCompanionRewriteFailure(pagePath, req.fetchFailures, RUNTIME.command);
        return textResponse({
          body: `${companionRewriteWarning(pagePath, req.fetchFailures)}\n`,
          contentType: 'text/plain; charset=utf-8',
          request: context.request,
          requestHeadersAvailable: req.requestHeadersAvailable,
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
      requestHeadersAvailable: req.requestHeadersAvailable,
      status: source?.status ?? 200,
      headers: representationHeaders(
        source,
        req.encodedMdPagePath ?? req.mdPagePath,
        context,
        false,
      ),
    });
  }
  return null;
}

/**
 * Every other GET or HEAD: the project response, negotiated to Markdown when
 * the caller prefers it, with markers redacted and the semantic graph added.
 * @param {import('./request-facts.js').RequestFacts} req
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @returns {Promise<Response>}
 */
export async function negotiateHtml(req, context, next) {
  const negotiation = RUNTIME.config.markdown.enabled ? RUNTIME.config.markdown.negotiation : 'off';
  const wantsMarkdown =
    req.requestHeadersAvailable &&
    negotiation !== 'off' &&
    prefersMarkdown(context.request.headers.get('accept'));
  const pagePath = normalizePath(req.pathname);
  const encodedPagePath = normalizePath(req.encodedPathname);
  const response = await next();
  const conditionalRetry = req.requestHeadersAvailable && response.status === 304;
  if (isNullBodyStatus(response.status) && !conditionalRetry) return response;
  if (!conditionalRetry) {
    if (!isHtmlResponse(response)) return response;
    if (!isUtf8HtmlResponse(response) || !isIdentityEncoded(response) || response.status === 206) {
      return response;
    }
    if (response.status >= 300 && response.status < 400) {
      return redactAeoHeadMarkers(response, context.request, req.requestHeadersAvailable);
    }
    if (!response.ok) {
      return redactAeoHeadMarkers(response, context.request, req.requestHeadersAvailable);
    }
  }

  let decisionResponse = response;
  let html;
  if (conditionalRetry || req.method === 'HEAD') {
    const probe = await htmlFetcher(context, next, {
      preserveQuery: true,
      rewritePathname: encodedPagePath,
      collect: false,
      requestHeadersAvailable: req.requestHeadersAvailable,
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
  const eligible =
    RUNTIME.config.markdown.enabled &&
    isMarkdownEligible(pagePath, cleanHtml) &&
    descriptor?.directives?.generateMarkdown !== false;
  const vary = req.requestHeadersAvailable && negotiation !== 'off';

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
        requestHeadersAvailable: req.requestHeadersAvailable,
        status: source.status,
        headers: representationHeaders(source, encodedPagePath, context, true),
      });
    }
    cancelResponseBody(source);
  }

  const mode = RUNTIME.config.markdown.enabled ? RUNTIME.config.markdown.alternateLink : 'never';
  const href = `${basePrefix(RUNTIME.site.base)}${mdPathnameFor(encodedPagePath)}`;
  let output =
    eligible && mode !== 'never' ? withMarkdownAlternateLink(cleanHtml, href, mode) : cleanHtml;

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
        output = (
          await enrichRuntimePageGraph(output, page, RUNTIME, {
            pluginLoaders: RUNTIME_PLUGIN_LOADERS,
            catalogDescriptors,
            allowGlobal: true,
          })
        ).html;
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
    requestHeadersAvailable: req.requestHeadersAvailable,
  });
}
