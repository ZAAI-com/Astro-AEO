// @ts-check
import { RUNTIME } from './runtime-config.js';
import { basePrefix } from '../page/page-model.js';
import { inspectRootPathname } from '../shared/match.js';
import { COLLECT_FLAG } from '../page/page-marker.js';
import { pendingRuntimeCatalogRefresh } from './serve.js';
import {
  decodePathname,
  INTERNAL_REWRITES,
  LOOPBACK_COLLECT_PATHS,
  withCollectionFlag,
} from './internal-state.js';
import {
  bufferedInternalBody,
  isolateCorpusResponse,
  isolateInternalResponse,
} from './response-isolation.js';
import { redactAeoHeadMarkers } from './html-response.js';
import { createRequestFacts } from './request-facts.js';
import { servePluginTarget, serveOwnedArtifact } from './artifact-handlers.js';
import { serveCompanion, negotiateHtml } from './page-handlers.js';

/** Collection exclusions shared only with the enabled generated wrapper.
 * @param {import('astro').APIContext} context
 */
export function isInternalAeoRequest(context) {
  return (
    INTERNAL_REWRITES.has(context.locals) ||
    /** @type {Record<string, unknown>} */ (context.locals)[COLLECT_FLAG] === true ||
    (RUNTIME.command === 'dev' &&
      LOOPBACK_COLLECT_PATHS.has(decodePathname(context.url.pathname) ?? ''))
  );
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
  const cfContext = /** @type {{ cfContext?: { waitUntil?: unknown } } | undefined} */ (
    context.locals
  )?.cfContext;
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
  const decoded = decodePathname(context.url.pathname);
  if (decoded === null) return new Response(null, { status: 400 });
  const configuredBasePath = basePrefix(RUNTIME.site.base);
  const configuredBase = inspectRootPathname(configuredBasePath)?.decoded ?? configuredBasePath;
  if (configuredBase && decoded !== configuredBase && !decoded.startsWith(`${configuredBase}/`)) {
    return redactAeoHeadMarkers(await next(), context.request, requestHeadersAvailable);
  }
  if (RUNTIME.command === 'dev' && LOOPBACK_COLLECT_PATHS.has(decoded)) {
    // A development loopback re-request for a page whose in-process rewrite
    // failed. Render it with collection on so page markers behave exactly as
    // they do for an internal corpus render.
    return withCollectionFlag(context, true, () => next());
  }
  const req = createRequestFacts(context, decoded);
  return (
    (await servePluginTarget(req, context, next)) ??
    (await serveOwnedArtifact(req, context, next)) ??
    (await serveCompanion(req, context, next)) ??
    negotiateHtml(req, context, next)
  );
}
