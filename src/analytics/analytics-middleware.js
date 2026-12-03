// @ts-check
import { cachedRuntimeCatalogPages } from '../serving/serve.js';
import { createAnalytics } from './observe.js';
import { createConsoleSink } from './delivery.js';
import { mdPathnameFor, basePrefix } from '../page/page-model.js';
import { corpusRoutePatterns } from '../corpus/corpus-topology.js';

/** A promise's value only if it has already fulfilled, never waiting for it.
 * An already-fulfilled promise wins the race against the resolved marker.
 * @template T @param {Promise<T>} promise @returns {Promise<{ value: T } | null>}
 */
async function fulfilledValue(promise) {
  const marker = {};
  try {
    const result = await Promise.race([promise, marker]);
    return result === marker ? null : { value: /** @type {T} */ (result) };
  } catch {
    return null;
  }
}

/**
 * Enabled-only wrapper. Capture public request facts before Astro rewrites its
 * context; internal re-entries are filtered by the original middleware's state.
 * @param {(context: import('astro').APIContext, next: import('astro').MiddlewareNext) => Promise<Response>} middleware
 * @param {(context: import('astro').APIContext) => boolean} internal
 * @param {import('../serving/serve.js').Runtime} runtime
 * @param {import('../analytics.js').AnalyticsObserverOptions} options
 * @param {import('../analytics.js').AnalyticsSink} sink
 * @returns {import('astro').MiddlewareHandler}
 */
export function createAnalyticsMiddleware(middleware, internal, runtime, options, sink) {
  const base = basePrefix(runtime.site.base);
  let paths = runtime.staticPaths.map((path) => `${base}${path}`);
  let artifacts = runtime.config.markdown.enabled
    ? runtime.staticPaths.map((path) => `${base}${mdPathnameFor(path)}`)
    : [];
  const pagePatterns = (runtime.routePatterns ?? []).map(({ pattern, routePattern }) => ({
    pattern:
      base && !routePattern.startsWith(`${base}/`)
        ? new RegExp(`^${escape(base)}${pattern.source.replace(/^\^/, '')}`, pattern.flags)
        : pattern,
    routePattern:
      base && !routePattern.startsWith(`${base}/`) ? `${base}${routePattern}` : routePattern,
  }));
  const artifactPatterns = corpusRoutePatterns(runtime.config);
  // Gzip siblings exist only for text and RAG artifacts of a build-owned corpus; a runtime-owned one answers them 404.
  if (runtime.buildGzipsCorpus)
    artifactPatterns.push(
      ...artifactPatterns
        .filter((path) => /\.(?:txt|jsonl)$/.test(path))
        .map((path) => `${path}.gz`),
    );
  if (runtime.config.discovery.robots.enabled) artifactPatterns.push('/robots.txt');
  if (runtime.config.site.profile.enabled)
    artifactPatterns.push('/.well-known/domain-profile.json');
  if (runtime.config.schema.corpus.enabled)
    artifactPatterns.push(
      runtime.config.schema.corpus.graphPath,
      runtime.config.schema.corpus.mapPath,
    );
  for (const plugin of /** @type {any} */ (runtime).pluginManifest?.plugins ?? [])
    for (const claim of plugin.claims) artifactPatterns.push(claim.pathname);
  for (const path of artifactPatterns) if (!path.includes('[')) artifacts.push(`${base}${path}`);
  const initialArtifacts = artifacts;
  const consoleSink = createConsoleSink();
  const observer = createAnalytics({
    ...options,
    base,
    inventory: () => paths,
    artifacts: () => artifacts,
    patterns: [
      ...(runtime.config.markdown.enabled
        ? pagePatterns.map(({ routePattern }) => ({
            pattern: routeRegex(mdPathnameFor(routePattern)),
            routePattern: mdPathnameFor(routePattern),
            artifact: true,
          }))
        : []),
      ...artifactPatterns
        .filter((path) => path.includes('['))
        .map((path) => ({
          pattern: routeRegex(`${base}${path}`),
          routePattern: `${base}${path}`,
          artifact: true,
        })),
      ...pagePatterns,
    ],
    sink:
      runtime.command === 'dev' && options.adapter?.type !== 'console'
        ? async (event) => {
            consoleSink(event);
            await sink(event);
          }
        : sink,
  });
  /** @type {Promise<import('../page.js').PageDescriptor[]> | undefined} */
  let catalog;
  /** @type {Promise<import('../page.js').PageDescriptor[]> | undefined} */
  let pending;
  /** @param {Promise<import('../page.js').PageDescriptor[]>} known @param {import('../page.js').PageDescriptor[]} descriptors */
  const apply = (known, descriptors) => {
    try {
      paths = [
        ...new Set([...runtime.staticPaths, ...descriptors.map((page) => page.pathname)]),
      ].map((path) => `${base}${path}`);
      if (runtime.config.markdown.enabled)
        artifacts = [
          ...new Set([
            ...initialArtifacts,
            ...descriptors.map((page) => `${base}${mdPathnameFor(page.pathname)}`),
          ]),
        ];
      catalog = known;
    } catch {
      /* A malformed inventory does not affect visitor HTTP. */
    }
  };
  return async (context, next) => {
    const details = {
      pathname: context.url.pathname,
      internal: internal(context),
      prerendered: runtime.command === 'build' && context.isPrerendered,
      waitUntil: lifetime(context),
    };
    const request = context.request;
    const response = await middleware(context, next);
    if (!details.internal && !details.prerendered && ['GET', 'HEAD'].includes(request.method)) {
      const known = cachedRuntimeCatalogPages(runtime);
      if (known && known !== catalog) {
        // Use a listing that has already settled, usually because this request's
        // HTML enrichment awaited it. Never wait for one still in flight: an
        // observer must not delay the visitor's response.
        const settled = await fulfilledValue(known);
        if (settled) apply(known, settled.value);
        else if (pending !== known) {
          pending = known;
          // A newer listing may replace this one before it settles.
          known.then(
            (descriptors) => {
              if (cachedRuntimeCatalogPages(runtime) === known) apply(known, descriptors);
            },
            () => {},
          );
        }
      }
    }
    return observer.observe(request, response, details);
  };
}
/** Match only declared route mechanics, never expose matched parameter values. @param {string} path */
function routeRegex(path) {
  return new RegExp(
    `^${path
      .split(/(\[.*?\])/)
      .map((part) =>
        part.startsWith('[...') ? '.+' : part.startsWith('[') ? '[^/]+' : escape(part),
      )
      .join('')}/?$`,
  );
}
/** Only documented provider-local lifetimes, no request data or private Astro state. @param {import('astro').APIContext} context @returns {((work: Promise<void>) => void) | undefined} */
function lifetime(context) {
  const locals =
    /** @type {{ waitUntil?: (work: Promise<void>) => void; cfContext?: { waitUntil?: (work: Promise<void>) => void } }} */ (
      context.locals
    );
  if (typeof locals.waitUntil === 'function') return locals.waitUntil.bind(locals);
  if (typeof locals.cfContext?.waitUntil === 'function')
    return locals.cfContext.waitUntil.bind(locals.cfContext);
  return undefined;
}

/** @param {string} value */
// biome-ignore lint/suspicious/noShadowRestrictedNames: a local pattern escaper, not the legacy global
function escape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
