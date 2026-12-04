// @ts-check
// Every use of Astro's private request state lives here: the disposable
// FetchState for anonymous corpus renders, its fresh session and cache, the
// Astro 6.0-6.2 pipeline symbol, and the snapshot that restores a direct rewrite.
import { RUNTIME } from './runtime-config.js';
import { cancelResponseBody } from '../shared/http/respond.js';
import { ASTRO_6_LEGACY_PIPELINE, ASTRO_FETCH_STATE, INTERNAL_REWRITES } from './internal-state.js';
import { bodylessResponse, isTransformableInternalResponse } from './response-isolation.js';

// The probe can only observe the request state's shape, never the installed Astro
// version, so this must not assert which version the caller is running.
export const UNRECOGNIZED_CORPUS_STATE =
  'astro-aeo: the Astro request state was not recognized, so request-time corpora cannot render ' +
  'each page in a disposable state. Astro 6.0-6.2 does not expose one and should use ' +
  'build output; on Astro 6.3 or newer this is an astro-aeo compatibility gap.\n';

/**
 * Astro 6.3 and newer expose their request state on the API context. Corpus
 * renders use a disposable instance so private provider, locale, route, and
 * rewrite-counter caches cannot carry caller or page-to-page state.
 * @param {any} outerState
 * @param {Request} request
 * @param {boolean} collect
 * @param {import('./rewrite-diagnostics.js').FetchFailureSink} [failures]
 * @param {string} [sourcePathname]
 * @returns {Promise<Awaited<ReturnType<import('./serve.js').HtmlFetcher>>>}
 */
export async function renderFreshCorpusState(
  outerState,
  request,
  collect,
  failures,
  sourcePathname,
) {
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
export function constructFreshCorpusState(outerState, request, renderOptions) {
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
export function isOneArgumentFetchState(Ctor) {
  let current = Ctor;
  while (typeof current === 'function' && current !== Function.prototype) {
    if (current.length === 1) return true;
    current = Object.getPrototypeOf(current);
  }
  return false;
}

/** @param {any} outerState @param {any} freshState */
export async function provideFreshCache(outerState, freshState) {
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
      provider =
        typeof createProvider === 'function'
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
export async function provideFreshSession(outerState, freshState) {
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
    create: () =>
      new Session({
        cookies: freshState.cookies,
        config,
        runtimeMode:
          pipeline?.runtimeMode ?? (RUNTIME.command === 'dev' ? 'development' : 'production'),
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
export function snapshotLocals(locals) {
  const snapshot = new Map();
  for (const key of Reflect.ownKeys(locals)) {
    const descriptor = Object.getOwnPropertyDescriptor(locals, key);
    if (!descriptor) continue;
    snapshot.set(key, descriptor);
  }
  return snapshot;
}

/** @param {object} locals @param {Map<PropertyKey, PropertyDescriptor>} snapshot */
export function restoreLocals(locals, snapshot) {
  for (const key of Reflect.ownKeys(locals)) {
    if (snapshot.has(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(locals, key);
    if (descriptor?.configurable !== false) {
      try {
        delete (/** @type {any} */ (locals)[key]);
      } catch {}
    }
  }
  for (const [key, descriptor] of snapshot) {
    try {
      Object.defineProperty(locals, key, descriptor);
    } catch {}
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
export async function prepareRewriteState(context, outerLocals, legacyNext) {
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
export function legacyPipelineFor(context) {
  return /** @type {any} */ (context)[ASTRO_6_LEGACY_PIPELINE];
}

/**
 * Astro 6.3 and newer expose a constructible FetchState. It is the first Astro
 * API that lets a corpus page replace caller-bound private state, including the
 * client address, rather than merely shadowing public APIContext properties.
 * @param {import('astro').APIContext} context
 * @returns {any | null}
 */
export function disposableCorpusStateFor(context) {
  const state = /** @type {any} */ (context)[ASTRO_FETCH_STATE];
  return (state?.pipeline || state?.manifest) &&
    typeof state.constructor === 'function' &&
    typeof state.constructor.prototype?.rewrite === 'function'
    ? state
    : null;
}
