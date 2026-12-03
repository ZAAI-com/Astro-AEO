// @ts-check
// A direct `.md` companion request.
import { pagePathForMdPath } from '../../page/page-model.js';
import { renderMarkdownDocument } from '../../markdown/markdown-doc.js';
import { isIdentityEncoded, isNullBodyStatus } from '../../shared/http/respond.js';
import { canonicalRuntimePath, catalogRuntimePath } from './site.js';
import { runtimeCatalogPagesFor } from './catalogs.js';
import { pageFromHtml } from './page.js';

/** @typedef {import('../serve.js').Runtime} Runtime */
/** @typedef {import('../serve.js').HtmlFetcher} HtmlFetcher */
/** @typedef {import('../serve.js').MarkdownResult} MarkdownResult */
/** @typedef {import('../serve.js').RuntimeCatalogLoader} RuntimeCatalogLoader */
/** @typedef {import('../serve.js').RuntimeMarkdownRendererLoader} RuntimeMarkdownRendererLoader */
/** @typedef {import('../serve.js').RuntimePluginLoader} RuntimePluginLoader */

/**
 * @param {string} mdPathname
 * @param {Runtime} runtime
 * @param {HtmlFetcher} fetchHtml
 * @param {{ catalogLoaders?: RuntimeCatalogLoader[]; rendererLoaders?: RuntimeMarkdownRendererLoader[]; pluginLoaders?: RuntimePluginLoader[]; origin?: string; publicPathname?: string; failOnPluginIsolation?: boolean; requireSuccessfulSource?: boolean }} [opts]
 * @returns {Promise<MarkdownResult>}
 */
export async function serveMarkdown(mdPathname, runtime, fetchHtml, opts = {}) {
  const requestedPagePath = pagePathForMdPath(mdPathname);
  if (requestedPagePath === null) return { body: null, source: null };
  const pagePath = canonicalRuntimePath(requestedPagePath).canonical;

  const descriptors = await runtimeCatalogPagesFor(
    opts.catalogLoaders ?? [],
    runtime,
    opts.origin,
  );
  const descriptor = descriptors.find(
    (candidate) => catalogRuntimePath(candidate.pathname).canonical === pagePath,
  );
  const publicPathname = opts.publicPathname ??
    (descriptor
      ? catalogRuntimePath(descriptor.pathname).publicPathname
      : canonicalRuntimePath(requestedPagePath).publicPathname);
  const loaded = await fetchHtml(publicPathname);
  if (loaded === null || loaded.html === null) {
    return { body: null, source: loaded?.response ?? null };
  }
  if (isNullBodyStatus(loaded.response.status)) {
    return { body: null, source: loaded.response };
  }
  if (loaded.response.status === 206 || !isIdentityEncoded(loaded.response)) {
    return { body: null, source: loaded.response };
  }
  if (loaded.response.status >= 300 && loaded.response.status < 400) {
    return { body: null, source: loaded.response };
  }
  if (opts.requireSuccessfulSource && !loaded.response.ok) {
    return { body: null, source: loaded.response };
  }

  const page = await pageFromHtml(
    pagePath,
    loaded.html,
    runtime,
    {
      descriptor,
      allowAuthored: loaded.response.ok,
      origin: opts.origin,
      publicPathname,
      rendererLoaders: opts.rendererLoaders,
      pluginLoaders: opts.pluginLoaders,
      failOnPluginIsolation: opts.failOnPluginIsolation,
    },
  );
  if (!page || page.aeoTokens.includes('no-dotmd') || page.directives.generateMarkdown === false) {
    return { body: null, source: loaded.response };
  }
  return { body: renderMarkdownDocument(page, runtime.config), source: loaded.response };
}
