// @ts-check
// Page eligibility and the HTML and Markdown response headers the middleware
// answers with.
import { RUNTIME } from './runtime-config.js';
import { basePrefix, mdPathnameFor, pagePathForMdPath } from '../page/page-model.js';
import { inspectRootPathname, isIncluded, normalizePath } from '../shared/match.js';
import { extractPageMeta } from '../page/page-meta.js';
import { stripAeoHeadMarkers } from '../semantic/head.js';
import {
  cancelResponseBody,
  etagFor,
  inheritedRepresentationHeaders,
  isIdentityEncoded,
  isNotModified,
  isUtf8HtmlResponse,
  responseBodyForbidden,
  stripRepresentationMetadata,
  transformedHtmlContentType,
} from '../shared/http/respond.js';
import { stripBase } from './serve.js';
import {
  decodePathname,
  encodePathname,
  mergeCommaHeader,
  stripInternalHeaders,
  withTrailingSlash,
} from './internal-state.js';

/** @param {string} pathname @param {string} html */
export function isMarkdownEligible(pathname, html) {
  const { config } = RUNTIME;
  if (!isIncluded(pathname, config.pages)) return false;
  const meta = extractPageMeta(html);
  return (
    !meta.isRedirect &&
    !(config.pages.respectNoindex && meta.noindex) &&
    !meta.aeoTokens.has('skip') &&
    !meta.aeoTokens.has('no-dotmd')
  );
}

/** @param {string} pathname @param {string} html */
export function isSemanticEligible(pathname, html) {
  const { config } = RUNTIME;
  if (!isIncluded(pathname, config.pages)) return false;
  const meta = extractPageMeta(html);
  return (
    !meta.isRedirect &&
    !(config.pages.respectNoindex && meta.noindex) &&
    !meta.aeoTokens.has('skip')
  );
}

/**
 * @param {string} html
 * @param {Response} source
 * @param {Request} request
 * @param {{ vary: boolean; changed: boolean; requestHeadersAvailable: boolean }} options
 */
export async function htmlResponse(html, source, request, options) {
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
  const body = forbidden ? null : options.changed ? html : source.body;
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
export async function redactAeoHeadMarkers(response, request, requestHeadersAvailable) {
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
 * @param {string | null} pagePath
 * @param {import('astro').APIContext} context
 * @returns {Record<string, string>}
 */
function canonicalLink(pagePath, context) {
  if (pagePath === null) return {};
  const origin = RUNTIME.site.siteUrl || context.url.origin;
  return {
    link: `<${origin}${basePrefix(RUNTIME.site.base)}${withTrailingSlash(pagePath)}>; rel="canonical"`,
  };
}

/**
 * @param {Response | null | undefined} source
 * @param {string | null} pagePath
 * @param {import('astro').APIContext} context
 * @param {boolean} negotiated
 * @returns {Headers}
 */
export function representationHeaders(source, pagePath, context, negotiated) {
  const headers = inheritedRepresentationHeaders(source ?? undefined);
  // Successful representations only, as in the edge helpers: an error page
  // keeps the project's own policy, so a long-lived value cannot cache it.
  if (
    RUNTIME.config.markdown.cacheControl !== undefined &&
    (source?.ok || source?.status === 304)
  ) {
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

/**
 * @param {Response} source
 * @param {{ request: Request; origin: string; search: string }} original
 * @param {string} sourcePagePath
 * @returns {Response}
 */
export function forwardSourceResponse(source, original, sourcePagePath) {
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
