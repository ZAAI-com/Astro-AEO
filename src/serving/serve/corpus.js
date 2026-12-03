// @ts-check
// Live corpus serving: llms files, other corpus artifacts and the schema corpus.
import { validateRagReplacement } from '../../corpus/rag/rag-records.js';
import { normalizeVersionPages } from '../../corpus/versions/version-pages.js';
import { basePrefix } from '../../page/page-model.js';
import { planCorpusArtifacts } from '../../corpus/corpus-artifacts.js';
import { resolveSiteMeta } from '../../page/site-meta.js';
import { isIncluded } from '../../shared/match.js';
import { matchesExactPathname } from '../../output/artifact-path.js';
import {
  cancelResponseBody,
  isHtmlResponse,
  isIdentityEncoded,
  isNullBodyStatus,
  isUtf8HtmlResponse,
} from '../../shared/http/respond.js';
import { renderSchemaCorpus } from '../../semantic/schema-corpus.js';
import { siteScopeUrl, stableCanonical } from '../../shared/html/canonical.js';
import { loadRuntimePlugins } from '../../plugins/runtime/runtime-plugins.js';
import { loadRuntimeCorpusTokenizer } from '../../corpus/runtime/load-tokenizer.js';
import { parseDocument } from '../../shared/html/html-document.js';
import { readMarker } from '../../page/page-marker.js';
import {
  astroRouteLocale,
  normalizeOrigin,
  normalizePageAlternates,
  resolvePageLocale,
} from '../../shared/locale.js';
import { uniqueDiagnostics } from '../../shared/diagnostics.js';
import {
  RuntimeCorpusCollectionError,
  RuntimeCorpusPlanError,
  RuntimePageLifecycleError,
  RuntimeSchemaCorpusError,
} from './errors.js';
import { effectiveSiteUrl, emptyLocaleSnapshot, expectedPageOrigin } from './site.js';
import { buildRuntimePageInventory } from './inventory.js';
import { enrichRuntimePageGraph, pageFromHtml, runRuntimePageHooks } from './page.js';

/** @typedef {import('../serve.js').Runtime} Runtime */
/** @typedef {import('../serve.js').HtmlFetcher} HtmlFetcher */
/** @typedef {import('../serve.js').RuntimeCatalogLoader} RuntimeCatalogLoader */
/** @typedef {import('../serve.js').RuntimeMarkdownRendererLoader} RuntimeMarkdownRendererLoader */
/** @typedef {import('../serve.js').RuntimePluginLoader} RuntimePluginLoader */
/** @typedef {import('../serve.js').RuntimeCorpusTokenizerLoader} RuntimeCorpusTokenizerLoader */
/** @typedef {import('../serve.js').RuntimeDynamicRouteSource} RuntimeDynamicRouteSource */
/** @typedef {import('../serve.js').RuntimePageTarget} RuntimePageTarget */

/**
 * Keep intentional exclusions distinct from unavailable representations. Only
 * production aggregates require completeness; development keeps its diagnostics.
 * @param {Runtime} runtime
 * @param {HtmlFetcher} fetchHtml
 * @param {RuntimePageTarget} target
 * @returns {Promise<{ html: string; response: Response } | null>}
 */
async function loadCorpusPage(runtime, fetchHtml, target) {
  const strict = runtime.command !== 'dev';
  if (strict && !isIncluded(target.descriptor?.pathname ?? target.pathname, runtime.config.pages))
    return null;
  let loaded;
  try {
    loaded = await fetchHtml(target.publicPathname);
  } catch (error) {
    if (!strict) throw error;
    throw new RuntimeCorpusCollectionError();
  }
  const response = loaded?.response;
  // Reject every malformed declaration, including a valid charset followed by
  // an empty duplicate. Direct responses keep their existing decoding policy.
  const malformedCharset =
    /;\s*charset(?=\s|=|;|$)(?!\s*=\s*(?:"\s*utf-?8\s*"|utf-?8)\s*(?:;|$))/i.test(
      response?.headers.get('content-type') ?? '',
    );
  if (
    !loaded ||
    loaded.html === null ||
    !loaded.response.ok ||
    loaded.response.status === 206 ||
    !isIdentityEncoded(loaded.response) ||
    (strict && loaded.response.headers.has('content-range')) ||
    (strict &&
      (!loaded.html.trim() ||
        malformedCharset ||
        !isUtf8HtmlResponse(loaded.response) ||
        isNullBodyStatus(loaded.response.status)))
  ) {
    cancelResponseBody(response);
    if (
      strict &&
      (!response ||
        response.status >= 500 ||
        response.status === 304 ||
        (response.ok && !isNullBodyStatus(response.status) && isHtmlResponse(response)))
    )
      throw new RuntimeCorpusCollectionError();
    return null;
  }
  return { html: loaded.html, response: loaded.response };
}

/**
 * Collect the complete runtime page pipeline once and return the requested
 * logical corpus artifact. A null result means that the requested pathname is
 * not part of this host's deterministic plan.
 *
 * @param {string} pathname
 * @param {Runtime} runtime
 * @param {HtmlFetcher} fetchHtml
 * @param {{ note?: string; concurrency?: number; catalogLoaders?: RuntimeCatalogLoader[]; dynamicRouteSource?: RuntimeDynamicRouteSource | null; rendererLoaders?: RuntimeMarkdownRendererLoader[]; pluginLoaders?: RuntimePluginLoader[]; tokenizerLoader?: RuntimeCorpusTokenizerLoader; origin?: string }} [opts]
 * @returns {Promise<{ body: string; contentType: string } | null>}
 */
export async function serveCorpusArtifact(pathname, runtime, fetchHtml, opts = {}) {
  const activeOrigin = effectiveSiteUrl(runtime, opts.origin);
  const { targets: paths, descriptors } = await buildRuntimePageInventory(runtime, {
    catalogLoaders: opts.catalogLoaders,
    dynamicRouteSource: opts.dynamicRouteSource,
    origin: activeOrigin,
  });

  const deferPageHooks = Boolean(runtime.config.corpus.versions && opts.pluginLoaders?.length);
  const pages = await collectConcurrently(
    paths,
    Math.min(Math.max(opts.concurrency ?? 1, 1), 4),
    async (target) => {
      const loaded = await loadCorpusPage(runtime, fetchHtml, target);
      if (!loaded) return null;
      let page;
      try {
        page = await pageFromHtml(target.pathname, loaded.html, runtime, {
          descriptor: target.descriptor,
          origin: activeOrigin,
          publicPathname: target.publicPathname,
          rendererLoaders: opts.rendererLoaders,
          pluginLoaders: opts.pluginLoaders,
          failOnPluginIsolation: true,
          deferPageHooks,
        });
      } catch (error) {
        if (error instanceof RuntimePageLifecycleError) {
          throw new RuntimeCorpusPlanError('A runtime page plugin isolated a collected page.');
        }
        throw error;
      }
      if (!page) return null;
      if (deferPageHooks)
        return {
          page,
          loadedHtml: loaded.html,
          target,
          languageDeclaration: runtimeLanguageDeclaration(loaded.html, target.descriptor),
        };
      const enriched = await enrichRuntimePageGraph(loaded.html, page, runtime, {
        pluginLoaders: opts.pluginLoaders,
        catalogDescriptors: descriptors,
        origin: activeOrigin,
        allowGlobal: true,
      });
      if (enriched.isolated) {
        throw new RuntimeCorpusPlanError('A runtime graph plugin isolated a collected page.');
      }
      const headAlternates = runtimeHeadAlternates(loaded.html);
      const semanticPage = {
        ...page,
        ...(enriched.page ?? {}),
        ...(target.descriptor?.origin ? { origin: target.descriptor.origin } : {}),
        ...(target.descriptor?.locale ? { locale: target.descriptor.locale } : {}),
        ...(headAlternates.present
          ? {
              alternates: [
                ...headAlternates.value,
                ...(page.alternates ?? []).filter((alternate) => alternate.kind === 'version'),
              ],
            }
          : Array.isArray(target.descriptor?.alternates)
            ? { alternates: target.descriptor.alternates }
            : {}),
        representations: {
          ...page.representations,
          ...(enriched.page?.representations ?? {}),
          html: enriched.html,
        },
        diagnostics: uniqueDiagnostics(
          [...page.diagnostics, ...(enriched.page?.diagnostics ?? []), ...enriched.diagnostics],
          { details: true },
        ),
      };
      return {
        page: semanticPage,
        languageDeclaration: runtimeLanguageDeclaration(loaded.html, target.descriptor),
      };
    },
  );

  const snapshot = runtime.site.i18n ?? emptyLocaleSnapshot(activeOrigin);
  if (deferPageHooks) {
    const initial = normalizeVersionPages(
      pages.map(
        (collected) =>
          resolvePageLocale(collected.page, snapshot, {
            unresolvedLanguage: runtime.config.i18n.unresolvedLanguage,
            siteDefaultLocale: runtime.config.site.defaultLocale,
          }).page,
      ),
      runtime.config.corpus.versions,
      { base: runtime.site.base, i18n: snapshot },
    );
    if (initial.diagnostics.length)
      throw new RuntimeCorpusPlanError('Runtime version inventory failed validation.');
    const plugins = await loadRuntimePlugins(opts.pluginLoaders ?? [], runtime.command);
    for (let index = 0; index < pages.length; index++) {
      const collected = pages[index];
      if (!('loadedHtml' in collected) || collected.loadedHtml === undefined) continue;
      let page;
      try {
        page = await runRuntimePageHooks(
          initial.pages[index],
          plugins,
          [],
          initial.pages[index].pathname,
          { failOnPluginIsolation: true },
        );
      } catch (error) {
        if (error instanceof RuntimePageLifecycleError)
          throw new RuntimeCorpusPlanError('A runtime page plugin isolated a collected page.');
        throw error;
      }
      if (!page)
        throw new RuntimeCorpusPlanError('A runtime page plugin isolated a collected page.');
      const enriched = await enrichRuntimePageGraph(collected.loadedHtml, page, runtime, {
        pluginLoaders: opts.pluginLoaders,
        catalogDescriptors: descriptors,
        origin: activeOrigin,
        allowGlobal: true,
      });
      if (enriched.isolated)
        throw new RuntimeCorpusPlanError('A runtime graph plugin isolated a collected page.');
      const headAlternates = runtimeHeadAlternates(collected.loadedHtml);
      collected.page = {
        ...page,
        ...(enriched.page ?? {}),
        ...(headAlternates.present
          ? {
              alternates: [
                ...headAlternates.value,
                ...(page.alternates ?? []).filter((alternate) => alternate.kind === 'version'),
              ],
            }
          : {}),
        representations: {
          ...page.representations,
          ...(enriched.page?.representations ?? {}),
          html: enriched.html,
        },
        diagnostics: uniqueDiagnostics(
          [...page.diagnostics, ...(enriched.page?.diagnostics ?? []), ...enriched.diagnostics],
          { details: true },
        ),
      };
    }
  }

  const localized = [];
  for (const collected of pages) {
    const page = collected.page;
    const routeLocale = astroRouteLocale(page.pathname, activeOrigin, snapshot);
    const languagePage = { ...page };
    if (collected.languageDeclaration.present) {
      languagePage.language = collected.languageDeclaration.value;
    } else {
      delete languagePage.language;
    }
    const resolved = resolvePageLocale(
      { ...languagePage, origin: normalizeOrigin(page.origin) ?? activeOrigin },
      snapshot,
      {
        unresolvedLanguage: runtime.config.i18n.unresolvedLanguage,
        siteDefaultLocale: runtime.config.site.defaultLocale,
      },
    );
    if (resolved.excluded) continue;
    localized.push({
      ...resolved.page,
      origin: expectedPageOrigin(resolved.page, routeLocale, snapshot, activeOrigin),
    });
  }
  if (snapshot.locales.length === 0) {
    const concrete = [
      ...new Set(
        localized.flatMap((page) => (page.language && page.locale ? [page.language] : [])),
      ),
    ];
    if (concrete.length === 1) {
      for (let index = 0; index < localized.length; index++) {
        if (localized[index].locale == null) {
          localized[index] = { ...localized[index], locale: concrete[0], language: concrete[0] };
        }
      }
    }
  }
  const alternates = normalizePageAlternates(localized, {
    localDevelopment: runtime.command === 'dev' || runtime.command === 'preview',
  });
  // The build fails on hreflang validation errors; the runtime corpus must not
  // silently drop invalid or non-reciprocal links and serve a shorter plan.
  if (alternates.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    throw new RuntimeCorpusPlanError('Runtime hreflang alternates failed validation.');
  }
  const versioned = normalizeVersionPages(alternates.pages, runtime.config.corpus.versions, {
    base: runtime.site.base,
    i18n: snapshot,
  });
  if (versioned.diagnostics.length)
    throw new RuntimeCorpusPlanError('Runtime version alternates failed validation.');
  const home = versioned.pages.find((page) => page.pathname === '/');
  const siteMeta = resolveSiteMeta(runtime.config, activeOrigin, home?.title ?? '');
  const loadedTokenizer = await loadRuntimeCorpusTokenizer(opts.tokenizerLoader);
  const ragPlugins =
    runtime.config.corpus.rag.enabled && opts.pluginLoaders?.length
      ? await loadRuntimePlugins(opts.pluginLoaders, runtime.command)
      : undefined;
  const plan = await planCorpusArtifacts({
    pages: versioned.pages,
    ragHook: ragPlugins
      ? async (record) => {
          const result = await ragPlugins.run('rag:record', record, {
            pathname: record.metadata.pathname,
            validate: (value) => validateRagReplacement(value, record),
          });
          return {
            ...result,
            value: /** @type {import('../../index.js').RagRecordV1} */ (
              /** @type {unknown} */ (result.value)
            ),
          };
        }
      : undefined,
    config: runtime.config,
    siteMeta,
    origin: activeOrigin,
    base: runtime.site.base,
    i18n: snapshot,
    tokenizer: loadedTokenizer.implementation,
    tokenizerOptions: 'options' in loadedTokenizer ? loadedTokenizer.options : undefined,
    tokenizerProbed: true,
    tokenizerFallback:
      'fallback' in loadedTokenizer
        ? loadedTokenizer.fallback
        : runtime.config.corpus.tokenizer && !opts.tokenizerLoader
          ? 'preflight'
          : undefined,
    // Every page here is collected on demand, but the middleware serves each
    // one's `.md` companion, so the manifest must list it.
    requestTime: true,
    note: opts.note,
  });
  if (plan.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    throw new RuntimeCorpusPlanError('The runtime corpus plan failed validation.');
  }
  const archiveManifest = plan.manifests?.find((manifest) =>
    matchesExactPathname(pathname, manifest.pathname),
  );
  if (archiveManifest)
    return { body: archiveManifest.contents, contentType: 'application/json; charset=utf-8' };
  const requested = plan.artifacts.find((artifact) =>
    matchesExactPathname(pathname, artifact.pathname),
  );
  if (requested)
    return {
      body: requested.contents,
      contentType:
        requested.kind === 'rag'
          ? 'application/x-ndjson; charset=utf-8'
          : 'text/plain; charset=utf-8',
    };
  if (
    (pathname === '/llms/manifest.json' || matchesExactPathname(pathname, '/llms/manifest.json')) &&
    plan.manifestText
  ) {
    return { body: plan.manifestText, contentType: 'application/json; charset=utf-8' };
  }
  return null;
}

/**
 * Backward-compatible entry used by direct consumers and the existing test
 * suite. It delegates to the same complete planner used by middleware.
 * @param {'llms'|'llms-full'} kind
 * @param {Runtime} runtime
 * @param {HtmlFetcher} fetchHtml
 * @param {{ note?: string; concurrency?: number; catalogLoaders?: RuntimeCatalogLoader[]; dynamicRouteSource?: RuntimeDynamicRouteSource | null; rendererLoaders?: RuntimeMarkdownRendererLoader[]; pluginLoaders?: RuntimePluginLoader[]; tokenizerLoader?: RuntimeCorpusTokenizerLoader; origin?: string }} [opts]
 * @returns {Promise<string>}
 */
export async function serveLlmsIndex(kind, runtime, fetchHtml, opts = {}) {
  const pathname = kind === 'llms-full' ? '/llms-full.txt' : '/llms.txt';
  const result = await serveCorpusArtifact(pathname, runtime, fetchHtml, opts);
  return result?.body ?? '';
}

/**
 * Render one member of the opt-in semantic corpus pair using the same anonymous,
 * serial page rewrites as llms-full.txt.
 *
 * @param {'schema-graph'|'schema-map'} kind
 * @param {Runtime} runtime
 * @param {HtmlFetcher} fetchHtml
 * @param {{ catalogLoaders?: RuntimeCatalogLoader[]; dynamicRouteSource?: RuntimeDynamicRouteSource | null; rendererLoaders?: RuntimeMarkdownRendererLoader[]; pluginLoaders?: RuntimePluginLoader[]; origin?: string }} [opts]
 * @returns {Promise<{ body: string; contentType: string }>}
 */
export async function serveSchemaCorpus(kind, runtime, fetchHtml, opts = {}) {
  const siteUrl = stableCanonical(runtime.site.siteUrl);
  if (!siteUrl) throw new RuntimeSchemaCorpusError('A stable configured Astro site is required.');
  const { targets, descriptors } = await buildRuntimePageInventory(runtime, {
    catalogLoaders: opts.catalogLoaders,
    dynamicRouteSource: opts.dynamicRouteSource,
    origin: opts.origin,
  });

  const records = await collectConcurrently(targets, 1, async (target) => {
    const loaded = await loadCorpusPage(runtime, fetchHtml, target);
    if (!loaded) return null;
    let page;
    try {
      page = await pageFromHtml(target.pathname, loaded.html, runtime, {
        descriptor: target.descriptor,
        origin: opts.origin,
        publicPathname: target.publicPathname,
        rendererLoaders: opts.rendererLoaders,
        pluginLoaders: opts.pluginLoaders,
        failOnPluginIsolation: true,
      });
    } catch (error) {
      if (error instanceof RuntimePageLifecycleError) {
        throw new RuntimeSchemaCorpusError('A runtime page plugin isolated a collected page.');
      }
      throw error;
    }
    if (!page) return null;
    const enriched = await enrichRuntimePageGraph(loaded.html, page, runtime, {
      pluginLoaders: opts.pluginLoaders,
      catalogDescriptors: descriptors,
      allowGlobal: true,
    });
    if (enriched.isolated) {
      throw new RuntimeSchemaCorpusError('A runtime graph plugin isolated a collected page.');
    }
    const diagnostics = [
      ...page.diagnostics,
      ...(enriched.page?.diagnostics ?? []),
      ...enriched.diagnostics,
    ];
    if (diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
      throw new RuntimeSchemaCorpusError('A collected page failed semantic validation.');
    }
    const graph = enriched.normalizedGraph ?? enriched.graph;
    return graph ? { page: enriched.page ?? page, graph } : null;
  });
  const graphPath = `${basePrefix(runtime.site.base)}${runtime.config.schema.corpus.graphPath}`;
  const pair = renderSchemaCorpus(records, {
    graphUrl: new URL(graphPath, siteUrl).href,
    siteUrl: siteScopeUrl(siteUrl, runtime.site.base) ?? siteUrl,
    strictReferences: runtime.config.schema.strictReferences,
  });
  return kind === 'schema-map' ? pair.map : pair.graph;
}

/**
 * Preserve declaration provenance until semantic enrichment is complete. The
 * legacy page model exposes only the resolved string, which would otherwise
 * let site.defaultLocale incorrectly outrank Astro route and i18n defaults.
 * @param {string} html
 * @param {import('../../page.js').PageDescriptor | undefined} descriptor
 * @returns {{ present: boolean; value?: any }}
 */
function runtimeLanguageDeclaration(html, descriptor) {
  try {
    const document = parseDocument(html);
    const headMarker = document.querySelector('script[data-astro-aeo-head]');
    if (headMarker) {
      try {
        const value = JSON.parse(headMarker.textContent ?? '');
        if (value && typeof value === 'object' && Object.hasOwn(value, 'locale')) {
          return { present: true, value: value.locale };
        }
      } catch {}
    }
    const marker = readMarker(document);
    if (marker && Object.hasOwn(marker, 'language')) {
      return { present: true, value: marker.language };
    }
    if (descriptor && Object.hasOwn(descriptor, 'language')) {
      return { present: true, value: descriptor.language };
    }
    const root = document.documentElement;
    if (root?.hasAttribute('lang')) return { present: true, value: root.getAttribute('lang') };
  } catch {}
  return { present: false };
}

/** @param {string} html @returns {{ present: boolean; value: any[] }} */
function runtimeHeadAlternates(html) {
  try {
    const document = parseDocument(html);
    const marker = document.querySelector('script[data-astro-aeo-head]');
    if (!marker) return { present: false, value: [] };
    const value = JSON.parse(marker.textContent ?? '');
    if (value && typeof value === 'object' && Object.hasOwn(value, 'hreflang')) {
      return {
        present: true,
        value: Array.isArray(value.hreflang)
          ? value.hreflang.map((/** @type {any} */ alternate) => ({
              language: alternate?.language ?? alternate?.lang,
              url: alternate?.url ?? alternate?.href,
            }))
          : [],
      };
    }
  } catch {}
  return { present: false, value: [] };
}

/**
 * @template TItem, TResult
 * @param {TItem[]} items
 * @param {number} limit
 * @param {(item: TItem) => Promise<TResult | null>} run
 * @returns {Promise<TResult[]>}
 */
export async function collectConcurrently(items, limit, run) {
  /** @type {(TResult | null)[]} */
  const results = new Array(items.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await run(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return /** @type {TResult[]} */ (results.filter((r) => r !== null));
}
