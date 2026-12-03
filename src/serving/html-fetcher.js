// @ts-check
// In-process rewrites that load one page's HTML for a companion, a corpus or a
// probe, and the development loopback they fall back to. The loopback module is
// reached only through the generated loader, never imported here.
import { RUNTIME, RUNTIME_DEV_LOOPBACK_SOURCE } from './runtime-config.js';
import { basePrefix } from '../page/page-model.js';
import { cancelResponseBody, responseBodyForbidden } from '../shared/http/respond.js';
import {
  isForbiddenPrerenderedRewriteError,
  isNoMatchingStaticPathError,
} from './rewrite-diagnostics.js';
import {
  CORPUS_PURPOSE,
  decodePathname,
  INTERNAL_PURPOSE_HEADER,
  INTERNAL_REQUEST_HEADER,
  INTERNAL_REWRITES,
  LOOPBACK_COLLECT_PATHS,
  withCollectionFlag,
  withTrailingSlash,
} from './internal-state.js';
import {
  bodylessResponse,
  isolateInternalResponse,
  isTransformableInternalResponse,
  restoreAfterBody,
} from './response-isolation.js';
import {
  disposableCorpusStateFor,
  legacyPipelineFor,
  prepareRewriteState,
  renderFreshCorpusState,
  snapshotLocals,
} from './fresh-state.js';


/** @type {Promise<{ fetchHtml: (target: string) => Promise<import('./serve.js').HtmlLoad | null> } | null> | null} */
let loopbackTransport = null;

/**
 * @param {import('astro').APIContext} context
 * @param {import('astro').MiddlewareNext} next
 * @param {{ preserveQuery?: boolean; sanitizeCredentials?: boolean; rewritePathname?: string; collect?: boolean; requestHeadersAvailable?: boolean; failures?: import('./rewrite-diagnostics.js').FetchFailureSink }} [opts]
 * @returns {import('./serve.js').HtmlFetcher}
 */
export function htmlFetcher(context, next, opts = {}) {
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
 * @returns {Promise<import('./serve.js').HtmlLoad | null>}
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

/** @type {boolean | undefined} */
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
