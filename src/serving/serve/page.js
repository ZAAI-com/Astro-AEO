// @ts-check
// One request-time page: build it from HTML, run its hooks and enrich its graph.
import { buildPage, basePrefix } from '../../page/page-model.js';
import { createTurndown } from '../../extract/html-to-md.js';
import { enrichHtmlHead, stripAeoHeadMarkers } from '../../semantic/head.js';
import { siteScopeUrl } from '../../shared/html/canonical.js';
import { catalogBreadcrumbTrail } from '../../semantic/catalog-breadcrumbs.js';
import { reconcileSemanticEnvelope } from '../../semantic/semantic-envelope.js';
import {
  isExtractionEnvelope,
  isGraphEnvelope,
  isPageDescriptor,
  isPageMetadata,
  isPageRecord,
} from '../../plugins/plugin-validation.js';
import { loadRuntimeMarkdownRenderers } from '../../renderers/runtime/load-renderers.js';
import { loadRuntimePlugins } from '../../plugins/runtime/runtime-plugins.js';
import { routePatternFor } from '../../page/route-facts.js';
import { createSemanticPlugin } from '../../semantic/semantic-plugin.js';
import { uniqueDiagnostics } from '../../shared/diagnostics.js';
import { RuntimePageLifecycleError } from './errors.js';
import { siteForRequest } from './site.js';
import { runtimeCatalogPagesFor } from './catalogs.js';

/** @typedef {import('../serve.js').Runtime} Runtime */
/** @typedef {import('../serve.js').RuntimeCatalogLoader} RuntimeCatalogLoader */
/** @typedef {import('../serve.js').RuntimeMarkdownRendererLoader} RuntimeMarkdownRendererLoader */
/** @typedef {import('../serve.js').RuntimePluginLoader} RuntimePluginLoader */

/** @type {WeakMap<Runtime, Promise<import('turndown')>>} */
const runtimeTurndown = new WeakMap();

/**
 * @param {string} pathname
 * @param {string} html
 * @param {Runtime} runtime
 * @param {{ descriptor?: import('../../page.js').PageDescriptor; allowAuthored?: boolean; origin?: string; publicPathname?: string; rendererLoaders?: RuntimeMarkdownRendererLoader[]; pluginLoaders?: RuntimePluginLoader[]; failOnPluginIsolation?: boolean; deferPageHooks?: boolean }} [opts]
 * @returns {Promise<import('../../page/page-model.js').AeoPage | null>}
 */
export async function pageFromHtml(pathname, html, runtime, opts = {}) {
  const { descriptor: configuredDescriptor, origin } = opts;
  const allowAuthored = opts.allowAuthored ?? true;
  const pluginLoaders = opts.pluginLoaders ?? [];
  const plugins =
    pluginLoaders.length > 0 ? await loadRuntimePlugins(pluginLoaders, runtime.command) : null;
  /** @type {import('../../page.js').PageDescriptor | undefined} */
  let descriptor = allowAuthored ? configuredDescriptor : undefined;
  // Catalog descriptors retain their authored URL spelling through every
  // lifecycle hook, as they do during a build. The decoded request pathname is
  // still used for routing and source lookup, while publicPathname owns links.
  const lifecyclePathname = descriptor?.pathname ?? pathname;
  /** @type {import('../../index.js').Diagnostic[]} */
  const lifecycleDiagnostics = [];
  if (plugins) {
    const initialDescriptor = descriptor ?? { pathname: lifecyclePathname };
    const discovered = await plugins.run('page:discovered', initialDescriptor, {
      pathname: lifecyclePathname,
      validate: (value) => isPageDescriptor(value) && value.pathname === lifecyclePathname,
    });
    lifecycleDiagnostics.push(...discovered.diagnostics);
    if (discovered.isolated) return isolatedRuntimePage(opts, 'page:discovered');
    const candidate = /** @type {import('../../page.js').PageDescriptor} */ (
      /** @type {unknown} */ (discovered.value)
    );
    descriptor =
      configuredDescriptor !== undefined || !isMinimalPageDescriptor(candidate, lifecyclePathname)
        ? candidate
        : undefined;
  }
  const standalone = allowAuthored ? runtime.standaloneSources?.[pathname] : undefined;
  const configuredMarkdown =
    typeof descriptor?.markdown === 'string'
      ? descriptor.markdown
      : descriptor?.source?.kind === 'markdown' && typeof descriptor.source.body === 'string'
        ? descriptor.source.body
        : undefined;
  const descriptorMarkdown =
    configuredMarkdown ??
    (typeof standalone?.markdown === 'string' ? standalone.markdown : undefined);
  const sourceBody =
    descriptorMarkdown === undefined && typeof descriptor?.source?.body === 'string'
      ? descriptor.source.body
      : descriptorMarkdown === undefined &&
          standalone?.kind === 'mdx' &&
          typeof standalone.body === 'string'
        ? standalone.body
        : undefined;
  /** @type {'catalog' | 'markdown-route'} */
  const exactStrategy = configuredMarkdown !== undefined ? 'catalog' : 'markdown-route';
  /** @type {'catalog' | 'markdown-route'} */
  const authoredStrategy = descriptor ? 'catalog' : 'markdown-route';
  const authored =
    descriptor || standalone
      ? {
          ...(descriptorMarkdown !== undefined
            ? {
                markdown: descriptorMarkdown,
                strategy: exactStrategy,
              }
            : sourceBody !== undefined
              ? { body: sourceBody, strategy: authoredStrategy }
              : {}),
          ...(descriptor?.title !== undefined ? { title: descriptor.title } : {}),
          ...(descriptor?.description !== undefined ? { description: descriptor.description } : {}),
          ...(descriptor?.image !== undefined ? { image: descriptor.image } : {}),
          ...(descriptor?.language !== undefined ? { language: descriptor.language } : {}),
          ...(descriptor?.version !== undefined ? { version: descriptor.version } : {}),
          ...(descriptor?.versionGroup !== undefined
            ? { versionGroup: descriptor.versionGroup }
            : {}),
          ...(descriptor?.alternates !== undefined ? { alternates: descriptor.alternates } : {}),
          ...(descriptor?.dates?.published !== undefined
            ? { published: descriptor.dates.published }
            : {}),
          ...(descriptor?.dates?.modified !== undefined || descriptor?.lastModified !== undefined
            ? { lastModified: descriptor?.dates?.modified ?? descriptor?.lastModified }
            : {}),
          ...(descriptor?.authors ? { authors: descriptor.authors } : {}),
          ...(descriptor?.entities ? { entities: descriptor.entities } : {}),
          ...(descriptor?.directives ? { directives: descriptor.directives } : {}),
          ...(descriptor?.source?.kind
            ? { kind: descriptor.source.kind }
            : standalone?.kind
              ? { kind: standalone.kind }
              : {}),
          ...(descriptor?.extraction ? { extraction: descriptor.extraction } : {}),
          ...(descriptor?.sourcePath || descriptor?.source?.path || standalone?.path
            ? { path: descriptor?.sourcePath ?? descriptor?.source?.path ?? standalone?.path }
            : {}),
          ...(typeof descriptor?.source?.hash === 'string'
            ? { hash: descriptor.source.hash }
            : typeof standalone?.hash === 'string'
              ? { hash: standalone.hash }
              : {}),
        }
      : undefined;
  const result = await buildPage({
    pathname: lifecyclePathname,
    html,
    config: runtime.config,
    site: siteForRequest(runtime, origin),
    getTurndown: () => runtimeTurndownFor(runtime),
    authored,
    renderers: await loadRuntimeMarkdownRenderers(opts.rendererLoaders ?? []),
    allowMarker: allowAuthored,
    publicPathname: opts.publicPathname,
    routePattern:
      descriptor?.routePattern ??
      routePatternFor(
        `${basePrefix(runtime.site.base)}${opts.publicPathname ?? lifecyclePathname}`,
        runtime.routePatterns,
      ),
  });
  if ('skip' in result) return null;
  let page = {
    ...result.page,
    ...(Array.isArray(/** @type {any} */ (descriptor)?._generatedVersionAlternates)
      ? { _generatedVersionAlternates: /** @type {any} */ (descriptor)._generatedVersionAlternates }
      : {}),
    ...(descriptor?.origin ? { origin: descriptor.origin } : {}),
    ...(descriptor?.locale ? { locale: descriptor.locale } : {}),
    // A truthy non-array must not throw here; alternate normalization is the
    // authority on invalid entries.
    ...(Array.isArray(descriptor?.alternates)
      ? { alternates: descriptor.alternates.map((alternate) => ({ ...alternate })) }
      : {}),
  };
  if (runtime.config.corpus.versions && page.version === undefined)
    page = { ...page, version: runtime.config.corpus.versions.current };
  if (!plugins) return page;
  if (opts.deferPageHooks)
    return { ...page, diagnostics: [...page.diagnostics, ...lifecycleDiagnostics] };
  return runRuntimePageHooks(page, plugins, lifecycleDiagnostics, lifecyclePathname, opts);
}

/** The corpus can defer these hooks until all private markers are collected.
 * @param {import('../../page/page-model.js').AeoPage} page
 * @param {NonNullable<Awaited<ReturnType<typeof loadRuntimePlugins>>>} plugins
 * @param {import('../../index.js').Diagnostic[]} lifecycleDiagnostics
 * @param {string} lifecyclePathname
 * @param {{ failOnPluginIsolation?: boolean }} opts
 */
export async function runRuntimePageHooks(
  page,
  plugins,
  lifecycleDiagnostics,
  lifecyclePathname,
  opts,
) {
  const extracted = await plugins.run(
    'page:extract',
    {
      representations: page.representations,
      extraction: page.extraction ?? null,
      source: page.source,
    },
    {
      pathname: lifecyclePathname,
      validate: isExtractionEnvelope,
    },
  );
  lifecycleDiagnostics.push(...extracted.diagnostics);
  if (extracted.isolated) return isolatedRuntimePage(opts, 'page:extract');
  const extraction = /** @type {any} */ (extracted.value);
  page = {
    ...page,
    representations: extraction.representations,
    ...('extraction' in extraction ? { extraction: extraction.extraction ?? undefined } : {}),
    ...('source' in extraction ? { source: extraction.source ?? undefined } : {}),
    markdown: extraction.representations.markdown ?? '',
  };

  const { _generatedVersionAlternates: _generated, ...publicPage } = page;
  const transformed = await plugins.run('page:transform', publicPage, {
    pathname: lifecyclePathname,
    validate: (value) =>
      isPageRecord(value) && value.id === page.id && value.pathname === page.pathname,
  });
  lifecycleDiagnostics.push(...transformed.diagnostics);
  if (transformed.isolated) return isolatedRuntimePage(opts, 'page:transform');
  const replacement = /** @type {import('../../page/page-model.js').AeoPage} */ (
    /** @type {unknown} */ (transformed.value)
  );
  page = {
    ...page,
    ...replacement,
    title: replacement.metadata.title,
    description: replacement.metadata.description ?? '',
    markdown: replacement.representations.markdown ?? '',
    diagnostics: [...page.diagnostics, ...lifecycleDiagnostics],
  };

  const metadata = await plugins.run('page:metadata', page.metadata, {
    pathname: lifecyclePathname,
    validate: isPageMetadata,
  });
  if (metadata.isolated) return isolatedRuntimePage(opts, 'page:metadata');
  page = {
    ...page,
    metadata: /** @type {import('../../page/page-model.js').AeoPage['metadata']} */ (
      metadata.value
    ),
    title: /** @type {import('../../page/page-model.js').AeoPage['metadata']} */ (metadata.value)
      .title,
    description:
      /** @type {import('../../page/page-model.js').AeoPage['metadata']} */ (metadata.value)
        .description ?? '',
    diagnostics: [...page.diagnostics, ...metadata.diagnostics],
  };
  return page;
}

/**
 * Run the internal semantic transform first, then the public runtime graph
 * hooks from their build-validated manifest. A nonrecoverable user hook
 * isolates semantic output while leaving the application HTML available.
 *
 * @param {string} html
 * @param {import('../../page/page-model.js').AeoPage} page
 * @param {Runtime} runtime
 * @param {{ pluginLoaders?: RuntimePluginLoader[]; catalogLoaders?: RuntimeCatalogLoader[]; catalogDescriptors?: readonly import('../../page.js').PageDescriptor[]; origin?: string; allowGlobal?: boolean }} [opts]
 */
export async function enrichRuntimePageGraph(html, page, runtime, opts = {}) {
  const { _generatedVersionAlternates: _generated, ...publicPage } = page;
  const catalogDescriptors =
    opts.catalogDescriptors ??
    (await runtimeCatalogPagesFor(opts.catalogLoaders ?? [], runtime, opts.origin));
  const input = {
    html,
    page: publicPage,
    site: runtime.site,
    allowGlobal: opts.allowGlobal ?? true,
    breadcrumbTrail: catalogBreadcrumbTrail(page.pathname, catalogDescriptors, runtime.site),
  };
  const internalPlugins = await loadRuntimePlugins(
    internalSemanticLoaders(runtime.config),
    runtime.command,
  );
  const internalResult = await internalPlugins.run('graph:build', input, {
    pathname: page.pathname,
    validate: isGraphEnvelope,
  });
  if (internalResult.isolated) throw new Error('astro-aeo: internal semantic enrichment failed.');
  // These diagnostics originate in our trusted internal module, not a user
  // hook. Preserve their locations/messages rather than the external-plugin
  // redaction envelope, so inspect-only findings can be deduplicated correctly.
  const internal = /** @type {ReturnType<typeof enrichHtmlHead>} */ ({
    .../** @type {any} */ (internalResult.value),
    diagnostics: /** @type {any} */ (internalResult.value).semanticDiagnostics,
  });
  const loaders = opts.pluginLoaders ?? [];
  if (loaders.length === 0) return { ...internal, isolated: false };

  const inspected = enrichHtmlHead({
    html,
    page: publicPage,
    config: runtime.config,
    site: runtime.site,
    allowGlobal: opts.allowGlobal ?? true,
    inspectAuthored: true,
    breadcrumbTrail: catalogBreadcrumbTrail(page.pathname, catalogDescriptors, runtime.site),
  });
  const baseline = { ...internal, authoredGraph: inspected.authoredGraph };
  const inspectedDiagnostics = uniqueDiagnostics(
    [...internal.diagnostics, ...inspected.diagnostics],
    { details: true },
  );

  const plugins = await loadRuntimePlugins(loaders, runtime.command);
  const initial = {
    html: internal.html,
    page: internal.page,
    site: runtime.site,
    graph: internal.graph,
    normalizedGraph: internal.normalizedGraph,
    explicit: internal.explicit,
  };
  const semantic = await plugins.run('graph:build', initial, {
    pathname: page.pathname,
    validate: (value) =>
      isGraphEnvelope(value, {
        id: page.id,
        pathname: page.pathname,
        site: runtime.site,
      }),
  });
  if (semantic.isolated) {
    return {
      html: stripAeoHeadMarkers(html),
      page: internal.page,
      graph: null,
      normalizedGraph: undefined,
      explicit: internal.explicit,
      canonicalUrl: internal.canonicalUrl,
      diagnostics: uniqueDiagnostics([...inspectedDiagnostics, ...semantic.diagnostics], {
        details: true,
      }),
      isolated: true,
    };
  }
  const reconciled = reconcileSemanticEnvelope({
    baseline,
    value: /** @type {any} */ (semantic.value),
    siteUrl: siteScopeUrl(runtime.site.siteUrl, runtime.site.base),
    strictReferences: runtime.config.schema.strictReferences,
    pathname: page.pathname,
  });
  if (!reconciled.valid) {
    return {
      html: stripAeoHeadMarkers(html),
      page: internal.page,
      graph: null,
      normalizedGraph: undefined,
      explicit: internal.explicit,
      canonicalUrl: internal.canonicalUrl,
      diagnostics: uniqueDiagnostics(
        [...inspectedDiagnostics, ...semantic.diagnostics, ...reconciled.diagnostics],
        { details: true },
      ),
      isolated: true,
    };
  }
  const value = reconciled.value;
  return {
    html: value.html,
    page: value.page,
    graph: value.graph,
    normalizedGraph: value.normalizedGraph,
    explicit: value.explicit,
    canonicalUrl:
      typeof value.page?.canonicalUrl === 'string'
        ? value.page.canonicalUrl
        : internal.canonicalUrl,
    diagnostics: uniqueDiagnostics(
      [...inspectedDiagnostics, ...semantic.diagnostics, ...reconciled.diagnostics],
      { details: true },
    ),
    isolated: false,
  };
}

/** @type {WeakMap<object, RuntimePluginLoader[]>} */
const internalSemanticModules = new WeakMap();

/** @param {import('../../index.js').ResolvedAstroAeoConfig} config */
function internalSemanticLoaders(config) {
  let loaders = internalSemanticModules.get(config);
  if (!loaders) {
    loaders = [
      {
        name: 'astro-aeo:semantic',
        module: 'astro-aeo:semantic',
        stages: ['graph:build'],
        hookManifest: [{ stage: 'graph:build', ordinal: 0, cache: { pure: true, version: '2' } }],
        claims: [],
        load: async () => createSemanticPlugin(config),
      },
    ];
    internalSemanticModules.set(config, loaders);
  }
  return loaders;
}

/**
 * Ordinary page and Markdown callers retain the established null result when a
 * plugin is isolated. Ownership and corpus callers opt into an exception so a
 * failed lifecycle cannot silently transfer or omit output.
 *
 * @param {{ failOnPluginIsolation?: boolean }} opts
 * @param {string} stage
 * @returns {null}
 */
function isolatedRuntimePage(opts, stage) {
  if (opts.failOnPluginIsolation) throw new RuntimePageLifecycleError(stage);
  return null;
}

/** @param {import('../../page.js').PageDescriptor} value @param {string} pathname */
function isMinimalPageDescriptor(value, pathname) {
  return value.pathname === pathname && Object.keys(value).every((key) => key === 'pathname');
}

/**
 * @param {Runtime} runtime
 * @returns {Promise<import('turndown')>}
 */
function runtimeTurndownFor(runtime) {
  let td = runtimeTurndown.get(runtime);
  if (!td) {
    td = createTurndown();
    runtimeTurndown.set(runtime, td);
  }
  return td;
}
