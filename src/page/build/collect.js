// @ts-check
import { join } from 'node:path';
import { isAbsolute, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTurndown } from '../../extract/html-to-md.js';
import { makeTitleStripper } from '../page-meta.js';
import { buildPage, mdPathnameFor, toIsoTimestamp } from '../page-model.js';
import { createDistHtmlSource } from './dist-html.js';
import { getGitLastModified } from './git-mtime.js';
import { normalizePath } from '../../shared/match.js';
import { stripMarkersFromHtml } from '../page-marker.js';
import { hasFunction } from '../../cache/stage-cache.js';

/**
 * @typedef {import('../page-model.js').BuildPage} BuildPage
 * @typedef {import('../page-model.js').AeoPage} AeoPage
 */

/** @typedef {BuildPage} PageInfo */

/**
 * @typedef {object} CollectContext
 * @property {URL} distDir
 * @property {string} siteUrl              Site origin without trailing slash.
 * @property {string} base                 Astro base path (e.g. "" or "/docs").
 * @property {'always'|'never'|'ignore'} trailingSlash
 * @property {'directory'|'file'} buildFormat
 * @property {string} projectRoot          Absolute project root (for git mtime).
 * @property {Map<string, string>} routeEntrypoints  Normalized pathname -> source entrypoint.
 * @property {{ warn: (m: string) => void }} logger
 * @property {import('../../index.js').Diagnostic[]} [diagnostics]  Build diagnostics, for reporting skipped pages.
 * @property {import('../../renderers/markdown-renderers.js').MarkdownRendererEntry[]} [renderers]
 * @property {import('../../cache/stage-cache.js').StageCache} [cache]
 * @property {(pathname: string, stage: string, outcome: string) => void} [observe]
 */

/**
 * @param {import('../../page.js').PageDescriptor[]} rawPages
 * @param {import('../../index.js').ResolvedAstroAeoConfig} config
 * @param {CollectContext} ctx
 * @returns {Promise<BuildPage[]>}
 */
export async function collectPages(rawPages, config, ctx) {
  const source = createDistHtmlSource({ distDir: ctx.distDir, buildFormat: ctx.buildFormat });
  const strip = makeTitleStripper(config.pages.stripTitleSuffix);
  /** @type {Promise<import('turndown')> | undefined} */
  let td;
  const getTurndown = () => (td ??= createTurndown());
  const site = { siteUrl: ctx.siteUrl, base: ctx.base, trailingSlash: ctx.trailingSlash };
  /** @type {BuildPage[]} */
  const pages = [];

  for (const raw of rawPages) {
    const pathname = normalizePath(raw.pathname || '/');

    const read = source.read(pathname);
    const authored = authoredSource(raw, pathname, ctx);
    if (!read && authored?.markdown === undefined && authored?.body === undefined) {
      ctx.logger.warn(`astro-aeo: could not read built HTML for ${pathname}, skipping`);
      // The page is still live, it just could not be read. Report it so consumers of
      // the diagnostics manifest, and IndexNow, can tell this apart from a deletion.
      ctx.diagnostics?.push({
        version: 1,
        code: 'page-html-unreadable',
        severity: 'warning',
        message: `The built HTML for ${pathname} could not be read, so the page was skipped.`,
        pathname,
      });
      ctx.observe?.(pathname, 'skip', 'unreadable');
      continue;
    }

    const html = read?.html ?? descriptorDocument(raw);
    const rendererIdentities = (ctx.renderers ?? []).map((renderer) => ({
      name: renderer.name,
      module: renderer.module,
      options: renderer.options,
      cache: renderer.cache,
      inline: renderer.inline,
    }));
    const cache = ctx.cache;
    const { hash: _claimedHash, ...authoredInputs } = authored ?? {};
    const inputs = {
      pathname,
      html,
      authored: authored ? authoredInputs : undefined,
      rendering: raw.rendering ?? 'prerendered',
      routePattern: raw.routePattern,
      site,
      pages: {
        include: config.pages.include,
        exclude: config.pages.exclude,
        respectNoindex: config.pages.respectNoindex,
        stripTitleSuffix: config.pages.stripTitleSuffix,
      },
      extraction: config.markdown.extraction,
      defaultLocale: config.site.defaultLocale,
      renderers: rendererIdentities,
    };
    const cacheable = Boolean(
      cache &&
        !hasFunction(inputs) &&
        (ctx.renderers ?? []).every(
          (renderer) =>
            !renderer.inline &&
            renderer.cache?.pure === true &&
            typeof renderer.cache.version === 'string',
        ),
    );
    const cacheKey = cacheable ? cache?.key('normalization-v4', inputs) : undefined;
    const cached = cacheKey ? cache?.get(cacheKey) : undefined;
    const reusable = validCachedPageResult(cached);
    ctx.observe?.(pathname, 'normalization', reusable ? 'hit' : cacheKey ? 'miss' : 'bypass');
    const finishCapture = !reusable && cacheKey ? cache?.capture?.() : undefined;
    let result;
    /** @type {string[] | undefined} */
    let dependencies;
    try {
      result = reusable
        ? 'skip' in cached
          ? { skip: cached.skip }
          : {
              page: {
                ...cached.page,
                representations: {
                  ...cached.page.representations,
                  html: stripMarkersFromHtml(html),
                },
              },
            }
        : await buildPage({
            pathname,
            html,
            config,
            site,
            getTurndown,
            strip,
            authored,
            renderers: ctx.renderers,
            rendering: raw.rendering ?? 'prerendered',
            routePattern: raw.routePattern,
            extractionCache: hasFunction(config.markdown.extraction) ? undefined : cache,
          });
    } finally {
      dependencies = finishCapture?.();
    }
    if ('skip' in result) {
      ctx.observe?.(pathname, 'skip', String(result.skip));
      // Put whenever the entry was not reusable, so an invalid cached value is
      // overwritten instead of being rebuilt on every build.
      if (cacheKey && !reusable) ctx.cache?.put(cacheKey, { skip: result.skip });
      continue;
    }

    // Cache the extraction result before the lastModified merge below. The raw
    // descriptor and git dates are not cache-key inputs, so a cached copy of
    // them would freeze a page's modified date at its first extraction.
    if (cacheKey && !reusable && result.page.diagnostics.length === 0) {
      const { html: _html, ...cachedRepresentations } = result.page.representations;
      // `origin` is descriptor passthrough, not an extraction result. Keep it out
      // of the payload, like htmlPath/mdPath, so it is not part of the cache key.
      const { htmlPath: _htmlPath, mdPath: _mdPath, origin: _origin, ...cachedPage } = result.page;
      ctx.cache?.put(
        cacheKey,
        {
          page: {
            ...cachedPage,
            representations: cachedRepresentations,
          },
        },
        dependencies,
      );
    }

    const lastModified =
      result.page.lastModified ??
      toIsoTimestamp(raw.lastModified) ??
      gitLastModified(pathname, config, ctx);

    const page = {
      ...result.page,
      ...(lastModified
        ? {
            dates: { ...result.page.dates, modified: lastModified },
            lastModified,
          }
        : {}),
      // A catalog may place a page on another configured host. buildPage never
      // sees this, so carry the descriptor's origin across exactly as the
      // runtime inventory does. Callers without one keep the site origin that
      // resolvePageLocale assigns later.
      ...(typeof raw.origin === 'string' && raw.origin ? { origin: raw.origin } : {}),
      htmlPath: read?.htmlPath ?? '',
      mdPath: join(source.root, mdPathnameFor(pathname)),
    };
    pages.push(page);
  }

  return pages;
}

/**
 * @param {unknown} value
 * @returns {value is { skip: string } | { page: any }}
 */
function validCachedPageResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = /** @type {any} */ (value);
  if (typeof candidate.skip === 'string') {
    return ['excluded', 'redirect', 'noindex', 'skip-token'].includes(candidate.skip);
  }
  return Boolean(
    candidate.page &&
      typeof candidate.page === 'object' &&
      typeof candidate.page.id === 'string' &&
      typeof candidate.page.pathname === 'string' &&
      candidate.page.representations &&
      typeof candidate.page.representations.markdown === 'string',
  );
}

/**
 * @param {import('../../page.js').PageDescriptor} descriptor
 * @param {string} pathname
 * @param {CollectContext} ctx
 * @returns {{ markdown?: string; body?: string; title?: string; description?: string; image?: string; language?: string; version?: string; versionGroup?: string; alternates?: import('../../index.js').PageAlternate[]; published?: string; lastModified?: string; authors?: unknown[]; entities?: unknown[]; directives?: Partial<Record<'index'|'includeInLlms'|'includeInLlmsFull'|'generateMarkdown', boolean>>; kind?: 'markdown'|'mdx'|'astro'|'cms'|'rendered'|'custom'; path?: string; hash?: string; strategy?: 'markdown-route'|'catalog'; extraction?: import('../../extract/extractor.js').ExtractionDiagnostics } | undefined}
 */
function authoredSource(descriptor, pathname, ctx) {
  const catalogMarkdown =
    typeof descriptor.markdown === 'string'
      ? descriptor.markdown
      : descriptor.source?.kind === 'markdown' && typeof descriptor.source.body === 'string'
        ? descriptor.source.body
        : undefined;
  const catalogBody =
    catalogMarkdown === undefined && typeof descriptor.source?.body === 'string'
      ? descriptor.source.body
      : undefined;
  const catalogSelected = catalogMarkdown !== undefined || catalogBody !== undefined;
  const entrypoint = ctx.routeEntrypoints.get(pathname);
  let routeBody;
  /** @type {'markdown' | 'mdx' | undefined} */
  let routeKind;
  if (entrypoint && /\.mdx?$/.test(entrypoint.replace(/[?#].*$/, ''))) {
    const cleaned = entrypoint.replace(/[?#].*$/, '');
    const path = cleaned.startsWith('file:')
      ? fileURLToPath(cleaned)
      : isAbsolute(cleaned)
        ? cleaned
        : resolve(ctx.projectRoot, cleaned);
    try {
      routeBody = stripLeadingFrontmatter(readFileSync(path, 'utf8'));
      routeKind = cleaned.endsWith('.mdx') ? 'mdx' : 'markdown';
    } catch {
      ctx.logger.warn(
        `astro-aeo: could not read Markdown source for ${pathname}; rendered extraction was used.`,
      );
    }
  }

  const hasCatalogFacts =
    catalogMarkdown !== undefined ||
    catalogBody !== undefined ||
    descriptor.title !== undefined ||
    descriptor.description !== undefined ||
    descriptor.image !== undefined ||
    descriptor.language !== undefined ||
    descriptor.version !== undefined ||
    descriptor.versionGroup !== undefined ||
    descriptor.alternates !== undefined ||
    descriptor.dates !== undefined ||
    descriptor.authors !== undefined ||
    descriptor.entities !== undefined ||
    descriptor.directives !== undefined ||
    descriptor.lastModified !== undefined ||
    descriptor.sourcePath !== undefined ||
    descriptor.source?.kind !== undefined ||
    descriptor.source?.path !== undefined ||
    descriptor.source?.hash !== undefined ||
    descriptor.extraction !== undefined;
  if (!hasCatalogFacts && routeBody === undefined) return undefined;

  const selectedKind = catalogSelected
    ? (descriptor.source?.kind ?? (catalogMarkdown !== undefined ? 'markdown' : undefined))
    : routeBody !== undefined
      ? routeKind
      : descriptor.source?.kind;

  return {
    ...(catalogMarkdown !== undefined
      ? { markdown: catalogMarkdown }
      : catalogBody === undefined && routeKind === 'markdown' && routeBody !== undefined
        ? { markdown: routeBody }
        : {}),
    ...(catalogBody !== undefined
      ? { body: catalogBody }
      : catalogMarkdown === undefined && routeKind === 'mdx' && routeBody !== undefined
        ? { body: routeBody }
        : {}),
    ...(descriptor.title !== undefined ? { title: descriptor.title } : {}),
    ...(descriptor.description !== undefined ? { description: descriptor.description } : {}),
    ...(descriptor.image !== undefined ? { image: descriptor.image } : {}),
    ...(descriptor.language !== undefined ? { language: descriptor.language } : {}),
    ...(descriptor.version !== undefined ? { version: descriptor.version } : {}),
    ...(descriptor.versionGroup !== undefined ? { versionGroup: descriptor.versionGroup } : {}),
    ...(descriptor.alternates !== undefined ? { alternates: descriptor.alternates } : {}),
    ...(descriptor.dates?.published !== undefined ? { published: descriptor.dates.published } : {}),
    ...(descriptor.dates?.modified !== undefined || descriptor.lastModified !== undefined
      ? { lastModified: descriptor.dates?.modified ?? descriptor.lastModified }
      : {}),
    ...(descriptor.authors ? { authors: descriptor.authors } : {}),
    ...(descriptor.entities ? { entities: descriptor.entities } : {}),
    ...(descriptor.directives ? { directives: descriptor.directives } : {}),
    ...(selectedKind ? { kind: selectedKind } : {}),
    ...(descriptor.sourcePath || descriptor.source?.path || entrypoint
      ? { path: descriptor.sourcePath ?? descriptor.source?.path ?? entrypoint }
      : {}),
    ...(typeof descriptor.source?.hash === 'string' ? { hash: descriptor.source.hash } : {}),
    ...(descriptor.extraction ? { extraction: descriptor.extraction } : {}),
    strategy: catalogSelected ? 'catalog' : routeBody !== undefined ? 'markdown-route' : 'catalog',
  };
}

/** @param {string} markdown @returns {string} */
export function stripLeadingFrontmatter(markdown) {
  if (!markdown.startsWith('---')) return markdown;
  return markdown.replace(/^---[\t ]*\r?\n[\s\S]*?\r?\n---[\t ]*(?:\r?\n|$)/, '');
}

/** @param {import('../../page.js').PageDescriptor} descriptor @returns {string} */
function descriptorDocument(descriptor) {
  const title = escapeHtml(descriptor.title ?? descriptor.pathname);
  const description = descriptor.description
    ? `<meta name="description" content="${escapeHtml(descriptor.description)}">`
    : '';
  return `<!doctype html><html><head><title>${title}</title>${description}</head><body><main></main></body></html>`;
}

/** @param {string} value @returns {string} */
function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * @param {string} pathname
 * @param {import('../../index.js').ResolvedAstroAeoConfig} config
 * @param {CollectContext} ctx
 * @returns {string | undefined}
 */
function gitLastModified(pathname, config, ctx) {
  if (!config.markdown.includeLastModified) return undefined;
  const entry = ctx.routeEntrypoints.get(pathname);
  if (!entry) return undefined;
  return toIsoTimestamp(getGitLastModified(join(ctx.projectRoot, entry), { cwd: ctx.projectRoot }));
}

export { absoluteUrl, mdHrefFor, urlPath } from '../page-model.js';
export { resolveHtmlPath } from './dist-html.js';
