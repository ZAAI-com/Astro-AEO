// @ts-check
// What a request is, derived from its URL and the runtime configuration: who
// owns the path, which artifact it names, and its memoized Markdown companion.
import {
  RUNTIME,
  RUNTIME_CATALOG_LOADERS,
  RUNTIME_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS,
} from './runtime-config.js';
import { basePrefix, pagePathForMdPath } from '../page/page-model.js';
import { normalizePath } from '../shared/match.js';
import { exactPathnameIdentity, matchesExactPathname } from '../output/artifact-path.js';
import { cancelResponseBody } from '../shared/http/respond.js';
import { artifactFor, runtimeArtifactOrigin, serveMarkdown, stripBase } from './serve.js';
import { createFetchFailureSink } from './rewrite-diagnostics.js';
import { encodePathname } from './internal-state.js';
import { htmlFetcher } from './html-fetcher.js';

/** @param {string} pathname @param {string} encodedPathname @returns {boolean} */
export function ownedByProject(pathname, encodedPathname) {
  if ((RUNTIME.projectPaths ?? RUNTIME.staticPaths).includes(pathname)) return true;
  return (
    RUNTIME.projectPatterns?.some((pattern) => {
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
    }) ?? false
  );
}

/** @param {ReturnType<typeof artifactFor>} artifact */
export function isSchemaArtifact(artifact) {
  return artifact === 'schema-graph' || artifact === 'schema-map';
}

/**
 * The semantic graph and XML map are one ownership group. If either configured
 * pathname is blocked by an external route, neither free member may be served.
 * A plugin claim also blocks the group because generated claims collide even
 * when a plugin requests replacement. The actually claimed pathname is still
 * arbitrated separately so it returns the shared generic 500 response.
 */
export function runtimeSchemaPairBlocked() {
  const corpus = RUNTIME.config.schema.corpus;
  if (!corpus.enabled) return false;
  const paths = [corpus.graphPath, corpus.mapPath];

  if (
    RUNTIME_PLUGIN_LOADERS.some((loader) =>
      loader.claims.some((claim) =>
        paths.some((path) => matchesExactPathname(configuredPathKey(path), claim.pathname)),
      ),
    )
  ) {
    return true;
  }

  const prefix = basePrefix(RUNTIME.site.base);
  return paths.some((configuredPath) => {
    const decodedPath = configuredPathKey(configuredPath);
    if (decodedPath === null) return true;
    const servedPath = normalizePath(`${prefix}${configuredPath}`);
    if (
      RUNTIME.config.artifacts.replace.some((replacement) =>
        matchesExactPathname(servedPath, replacement),
      )
    )
      return false;
    return ownedByProject(decodedPath, configuredPath);
  });
}

/** @param {unknown} pathname @returns {string | null} */
export function configuredPathKey(pathname) {
  try {
    return exactPathnameIdentity(pathname).key;
  } catch {
    return null;
  }
}

/**
 * The build emitted these bytes and a request-time render would omit every
 * getStaticPaths() result, so answering here would shadow the file with a shorter
 * one. Astro has no removeRoute, so the injected fallback route cannot be withdrawn
 * and declining surfaces as its 404 rather than as a fall through to the deployment's
 * static handler. That is only worth it when the two answers would actually differ.
 * @returns {boolean}
 */
export function buildOwnsInventoryArtifact() {
  return Boolean(RUNTIME.buildOwnsCorpora) && Boolean(RUNTIME.dynamicPagesUnreachable);
}

/** @param {ReturnType<typeof artifactFor>} artifact */
export function isOriginScopedArtifact(artifact) {
  return (
    artifact === 'domain-profile' ||
    artifact === 'llms' ||
    artifact === 'llms-full' ||
    artifact === 'corpus'
  );
}

/**
 * What one request is answered from: values derived once from its URL and the
 * runtime configuration, its failure sink, the request as it arrived, and the
 * lazily memoized Markdown companion resolution.
 * @typedef {object} RequestFacts
 * @property {boolean} requestHeadersAvailable
 * @property {string} method
 * @property {{ request: Request; origin: string; search: string }} original
 * @property {string} pathname
 * @property {string} encodedPathname
 * @property {boolean} projectOwned
 * @property {boolean} coreReplacementAuthorized
 * @property {string | null} mdPagePath
 * @property {string | null} encodedMdPagePath
 * @property {boolean} companionAvailable
 * @property {import('./rewrite-diagnostics.js').FetchFailureSink} fetchFailures
 * @property {(context: import('astro').APIContext, next: import('astro').MiddlewareNext, failClosed?: boolean) => ReturnType<typeof serveMarkdown>} resolveMarkdownCompanion
 * @property {string | null} activeArtifactOrigin
 * @property {ReturnType<typeof artifactFor>} configuredArtifact
 * @property {ReturnType<typeof artifactFor>} artifact
 */

/**
 * Build once per request, after the base and loopback checks and before any
 * rewrite, so `original` is the request as it arrived.
 * @param {import('astro').APIContext} context
 * @param {string} decoded the decoded request pathname
 * @returns {RequestFacts}
 */
export function createRequestFacts(context, decoded) {
  const requestHeadersAvailable = !context.isPrerendered;
  const method = context.request.method;
  const original = {
    request: context.request,
    origin: context.url.origin,
    search: context.url.search,
  };
  const pathname = stripBase(decoded, RUNTIME.site.base);
  const encodedPathname = encodePathname(pathname);

  const servedRequestPath = normalizePath(decoded);
  const coreReplacementAuthorized = RUNTIME.config.artifacts.replace.some((configured) =>
    matchesExactPathname(servedRequestPath, configured),
  );
  const projectOwned = ownedByProject(pathname, encodedPathname);
  const mdPagePath = pagePathForMdPath(pathname);
  const encodedMdPagePath =
    pagePathForMdPath(encodedPathname) ?? (mdPagePath === null ? null : encodeURI(mdPagePath));
  const companionAvailable =
    RUNTIME.config.markdown.enabled &&
    mdPagePath !== null &&
    (!projectOwned || coreReplacementAuthorized);
  // One sink per request. Every fetcher below records into it, so a failed
  // internal rewrite can be named instead of silently shortening the corpus.
  const fetchFailures = createFetchFailureSink();
  /** @type {ReturnType<typeof serveMarkdown> | undefined} */
  let markdownResolution;
  // The caller passes its own context and next, so the facts never hold them.
  // The first call creates the fetchers and fixes failClosed, as before.
  /**
   * @param {import('astro').APIContext} context
   * @param {import('astro').MiddlewareNext} next
   * @param {boolean} [failClosed]
   */
  const resolveMarkdownCompanion = (context, next, failClosed = false) => {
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
  const configuredArtifact =
    isOriginScopedArtifact(requestedArtifact) && !activeArtifactOrigin ? null : requestedArtifact;
  const schemaPairBlocked = isSchemaArtifact(configuredArtifact) && runtimeSchemaPairBlocked();
  const artifact =
    (projectOwned && !coreReplacementAuthorized) || schemaPairBlocked ? null : configuredArtifact;
  return {
    requestHeadersAvailable,
    method,
    original,
    pathname,
    encodedPathname,
    projectOwned,
    coreReplacementAuthorized,
    mdPagePath,
    encodedMdPagePath,
    companionAvailable,
    fetchFailures,
    resolveMarkdownCompanion,
    activeArtifactOrigin,
    configuredArtifact,
    artifact,
  };
}
