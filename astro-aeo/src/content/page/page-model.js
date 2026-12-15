// @ts-check
import { isPageVersion, isVersionGroup } from './page-version.js';
import { createTurndown } from '../extract/html-to-md.js';
import { extractMarkdown } from '../extract/extractor.js';
import { extractMetaContent, extractPageMeta, makeTitleStripper } from './page-meta.js';
import { isIncluded, normalizePath } from '../../base/shared/match.js';
import { parseDocument } from '../../base/shared/html/html-document.js';
import { readMarker, removeMarkers, stripMarkersFromHtml } from './page-marker.js';
import { authoredCanonical, configuredCanonical, stableCanonical } from '../../base/shared/html/canonical.js';
import { resolveMarkdownWithRenderers } from '../renderers/markdown-renderers.js';
import { sourceKindFor } from './source-kind.js';
import { sha256Digest } from '../../base/shared/hash.js';
import { basePrefix } from '../../base/shared/base-path.js';

/**
 * @typedef {object} SiteFacts
 * @property {string} siteUrl                          Origin without a trailing slash.
 * @property {string} [stableSiteUrl]                  Configured Astro site only.
 * @property {string} base                             Astro base path ("" or "/docs").
 * @property {'always'|'never'|'ignore'} trailingSlash
 */

/**
 * @typedef {object} AeoPageRecord
 * @property {string} id
 * @property {string} pathname       Normalized: leading slash, no trailing slash except root.
 * @property {string} [routePattern]
 * @property {string} url            Absolute URL, honouring base and trailingSlash.
 * @property {string} [canonicalUrl]
 * @property {string} [markdownUrl]
 * @property {string} [origin]
 * @property {string} [locale]
 * @property {string} [language]
 * @property {string} [version]      Documentation version label.
 * @property {string} [versionGroup]
 * @property {import('../../entries/index.js').PageAlternate[]} [alternates]
 * @property {boolean} [versionLinks]
 * @property {{ requested: string; source?: string }} [localeFallback]
 * @property {import('../../entries/index.js').VersionPageAlternate[]} [_generatedVersionAlternates] Internal derived-link tracking.
 * @property {boolean} [corpusExcluded] Internal corpus-planning exclusion marker.
 * @property {{ initial?: string; declared?: string; rendered?: string; siteDefault?: string }} [languageSources] Internal precedence inputs.
 * @property {{ title: string; description?: string; image?: string; canonicalSource?: 'authored'|'inferred' }} metadata
 * @property {{ html?: string; markdown?: string; plainText?: string }} representations
 * @property {{ published?: string; modified?: string }} [dates]
 * @property {import('../../entries/schema.js').EntityReference[]} authors
 * @property {import('../../entries/schema.js').SchemaEntity[]} entities
 * @property {{ index: boolean; includeInLlms: boolean; includeInLlmsFull: boolean; generateMarkdown: boolean }} directives
 * @property {string} mdHref         Root-relative, base-prefixed href to the .md companion.
 * @property {string} title
 * @property {string} description
 * @property {string} markdown
 * @property {'prerendered'|'on-demand'} rendering
 * @property {string} [lastModified]  ISO timestamp when known.
 * @property {string[]} aeoTokens
 * @property {import('../extract/extractor.js').ExtractionDiagnostics} [extraction]
 * @property {{ kind: 'markdown'|'mdx'|'astro'|'cms'|'rendered'|'custom'; strategy?: 'marker'|'markdown-route'|'rendered'|'catalog'; path?: string; body?: string; hash?: string }} source
 * @property {import('../../entries/index.js').Diagnostic[]} diagnostics
 */

/** @typedef {AeoPageRecord} AeoPage  Compatibility alias for existing internal imports. */

/**
 * A page plus the filesystem locations only a build has.
 * @typedef {AeoPageRecord & { htmlPath: string; mdPath: string }} BuildPage
 */

/** Why a page produced no record. Every branch is reported, never silently dropped. */
/** @typedef {'excluded'|'redirect'|'noindex'|'skip-token'} SkipReason */

/**
 * @param {string} pathname
 * @param {'always'|'never'|'ignore'} trailingSlash
 * @returns {string}
 */
export function urlPath(pathname, trailingSlash) {
  if (pathname === '/') return '/';
  return trailingSlash === 'never' ? pathname : `${pathname}/`;
}

/**
 * @param {string} origin  Site origin (or dev origin) without a trailing slash.
 * @param {string} base
 * @param {string} pathname
 * @param {'always'|'never'|'ignore'} trailingSlash
 * @returns {string}
 */
export function absoluteUrl(origin, base, pathname, trailingSlash) {
  return `${origin}${basePrefix(base)}${urlPath(pathname, trailingSlash)}`;
}

/**
 * @param {string} pathname
 * @param {string} [base]
 * @returns {string}
 */
export function mdHrefFor(pathname, base = '') {
  return `${basePrefix(base)}${mdPathnameFor(pathname)}`;
}

/**
 * @param {string} pathname
 * @returns {string}
 */
export function mdPathnameFor(pathname) {
  return pathname === '/' ? '/index.md' : `${pathname}.md`;
}

/**
 * @param {string} mdPathname
 * @returns {string | null}
 */
export function pagePathForMdPath(mdPathname) {
  if (!mdPathname.endsWith('.md')) return null;
  if (mdPathname === '/index.md') return '/';
  return normalizePath(mdPathname.slice(0, -'.md'.length));
}

// Importers of this module keep reading the helper here.
export { basePrefix };

/**
 * @param {object} input
 * @param {string} input.pathname
 * @param {string} input.html
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} input.config
 * @param {SiteFacts} input.site
 * @param {import('turndown')} [input.td]
 * @param {() => Promise<import('turndown')>} [input.getTurndown]
 * @param {{ markdown?: string; body?: string; title?: string; description?: string; image?: string; language?: string; version?: string; versionGroup?: string; alternates?: import('../../entries/index.js').PageAlternate[]; published?: string; lastModified?: string; authors?: unknown[]; entities?: unknown[]; directives?: Partial<Record<'index'|'includeInLlms'|'includeInLlmsFull'|'generateMarkdown', boolean>>; kind?: 'markdown'|'mdx'|'astro'|'cms'|'rendered'|'custom'; path?: string; hash?: string; strategy?: 'markdown-route'|'catalog'; extraction?: import('../extract/extractor.js').ExtractionDiagnostics }} [input.authored]
 * @param {import('../renderers/markdown-renderers.js').MarkdownRendererEntry[]} [input.renderers]
 * @param {boolean} [input.allowMarker]
 * @param {'prerendered'|'on-demand'} [input.rendering]
 * @param {string} [input.publicPathname] URL-encoded pathname used for emitted links.
 * @param {string} [input.routePattern]
 * @param {(title: string) => string} [input.strip]  Reused instance; derived from config when absent.
 * @param {{ key: (stage: string, inputs: unknown) => string; get: (key: string) => unknown; put: (key: string, value: unknown) => void }} [input.extractionCache]
 * @returns {Promise<{ page: AeoPage } | { skip: SkipReason }>}
 */
export async function buildPage({ pathname: rawPathname, html, config, site, td, getTurndown, authored, renderers = [], allowMarker = true, rendering = 'on-demand', publicPathname, routePattern, strip, extractionCache }) {
  const pathname = normalizePath(rawPathname || '/');
  const emittedPathname = normalizePath(publicPathname ?? pathname);

  if (!isIncluded(pathname, { include: config.pages.include, exclude: config.pages.exclude })) {
    return { skip: 'excluded' };
  }

  const meta = extractPageMeta(html, strip ?? makeTitleStripper(config.pages.stripTitleSuffix));
  if (meta.isRedirect) return { skip: 'redirect' };
  if (config.pages.respectNoindex && meta.noindex) return { skip: 'noindex' };
  if (meta.aeoTokens.has('skip')) return { skip: 'skip-token' };

  const url = absoluteUrl(site.siteUrl, site.base, emittedPathname, site.trailingSlash);

  const document = parseDocument(html);
  const marker = allowMarker ? readMarker(document) : null;
  removeMarkers(document);
  const cleanHtml = stripMarkersFromHtml(html);
  const stableSiteFacts = { ...site, siteUrl: site.stableSiteUrl ?? site.siteUrl };
  const configured = configuredCanonical(stableSiteFacts, emittedPathname);
  const stableSite = stableCanonical(site.stableSiteUrl ?? site.siteUrl);
  const authoredLink = authoredCanonical(cleanHtml, configured ?? stableSite);
  const canonicalUrl = authoredLink.canonical ?? configured;

  const authoredMarkdown = typeof authored?.markdown === 'string' ? authored.markdown : undefined;
  const markerMarkdown = typeof marker?.markdown === 'string' ? marker.markdown : undefined;
  const markerWins = markerMarkdown !== undefined;
  // An MDX entry body from `defineAeoPage({ source })`. It is never published
  // as Markdown: only a registered renderer may convert it, and otherwise the
  // rendered HTML is extracted. It still speaks for the page over a route source.
  const markerBody = !markerWins && marker?.sourceKind === 'mdx' && typeof marker.sourceBody === 'string' ? marker.sourceBody : undefined;
  const authoredWins = !markerWins && markerBody === undefined && authoredMarkdown !== undefined;
  const sourceMarkdown = markerMarkdown ?? (markerBody === undefined ? authoredMarkdown : undefined);
  const sourceBody = typeof marker?.sourceBody === 'string' ? marker.sourceBody : (markerMarkdown ?? markerBody ?? authoredMarkdown ?? authored?.body);
  const sourceHash = typeof sourceBody === 'string' ? await sha256Digest(sourceBody) : undefined;
  let markdown = '';
  /** @type {import('../extract/extractor.js').ExtractionDiagnostics | undefined} */
  let extraction = authoredWins ? authored?.extraction : undefined;
  /** @type {import('../../entries/index.js').Diagnostic[]} */
  const rendererDiagnostics = [];
  let rendererWins = false;
  /** @type {string | undefined} */
  let extractedPlainText;
  if (sourceMarkdown !== undefined) {
    markdown = sourceMarkdown;
  } else {
    if (renderers.length > 0) {
      const rendered = await resolveMarkdownWithRenderers(renderers, {
        pathname,
        html: document.toString(),
        ...(canonicalUrl ? { canonicalUrl } : {}),
        ...(routePattern ? { routePattern } : {}),
        rendering,
        ...(markerBody !== undefined
          ? {
              source: {
                kind: 'mdx',
                ...(typeof marker?.sourcePath === 'string' && marker.sourcePath ? { path: marker.sourcePath } : {}),
                body: markerBody,
              },
            }
          : authored?.kind
            ? {
                source: {
                  kind: authored.kind,
                  ...(authored.path ? { path: authored.path } : {}),
                  ...(typeof authored.body === 'string' ? { body: authored.body } : {}),
                  ...(sourceHash ? { hash: sourceHash } : {}),
                },
              }
            : {}),
        extraction: config.markdown.extraction,
      });
      rendererDiagnostics.push(...rendered.diagnostics);
      if (rendered.status === 'rendered') {
        markdown = rendered.markdown ?? '';
        extraction = rendered.extraction;
        rendererWins = true;
      }
    }
    if (!rendererWins) {
      // The fallback extraction identity is independent of renderer purity and
      // output policies. An unsafe renderer still runs on every build, but its
      // decline does not force an identical HTML conversion again.
      const key = extractionCache?.key('extraction-v3', {
        html: document.toString(),
        extraction: config.markdown.extraction,
        baseUrl: url,
      });
      const cached = key ? extractionCache?.get(key) : undefined;
      const reusable = cached && typeof cached === 'object' && typeof (/** @type {any} */ (cached).markdown) === 'string' && typeof (/** @type {any} */ (cached).plainText) === 'string' && typeof (/** @type {any} */ (cached).diagnostics?.strategy) === 'string';
      const extracted = reusable ? /** @type {ReturnType<typeof extractMarkdown>} */ (cached) : extractMarkdown(document, config.markdown.extraction, td ?? (await (getTurndown ?? createTurndown)()), { baseUrl: url });
      extractedPlainText = reusable ? /** @type {any} */ (cached).plainText : documentPlainText(document);
      if (key && !reusable) extractionCache?.put(key, { ...extracted, plainText: extractedPlainText });
      markdown = extracted.markdown;
      extraction = extracted.diagnostics;
    }
  }

  const title = marker?.title || authored?.title || meta.title;
  // A plugin marker that could not supply Markdown frames the rendered or renderer output the
  // way its converted pages are framed: the title as the top-level heading (unless the output
  // already has one) and the plugin's footer lines.
  if (typeof marker?.sourceFallback === 'string' && !markerWins) markdown = frameFallbackMarkdown(markdown, title, marker.fallbackFooter);
  const description = marker?.description || authored?.description || meta.description;
  const image = marker?.image || authored?.image || extractMetaContent(cleanHtml, { property: 'og:image' });
  const declaredLanguage = marker?.language || authored?.language || undefined;
  const version = [marker?.version, authored?.version].find(isPageVersion);
  const versionGroup = [marker?.versionGroup, authored?.versionGroup].find(isVersionGroup);
  const renderedLanguage = document.documentElement?.getAttribute('lang') || undefined;
  const language = declaredLanguage || renderedLanguage || config.site.defaultLocale;
  const published = toIsoTimestamp(marker?.published) ?? toIsoTimestamp(authored?.published);
  const modified = toIsoTimestamp(marker?.lastModified) ?? toIsoTimestamp(authored?.lastModified) ?? toIsoTimestamp(meta.modifiedTime);
  const markerDirectives = marker?.directives ?? {};
  const authoredDirectives = authored?.directives ?? {};
  /**
   * @param {'index'|'includeInLlms'|'includeInLlmsFull'|'generateMarkdown'} key
   * @param {boolean} fallback
   */
  const directive = (key, fallback) => (typeof markerDirectives[key] === 'boolean' ? markerDirectives[key] : typeof authoredDirectives[key] === 'boolean' ? authoredDirectives[key] : fallback);
  const sourcePath = typeof marker?.sourcePath === 'string' && marker.sourcePath ? marker.sourcePath : authored?.path;
  const kind = marker?.sourceKind ?? authored?.kind ?? sourceKindFor(sourcePath, sourceMarkdown !== undefined);
  const mdHref = mdHrefFor(emittedPathname, site.base);
  const markdownUrl = stableSite ? new URL(mdHref, stableSite).href : undefined;
  const authors = Array.isArray(marker?.authors) ? marker.authors : Array.isArray(authored?.authors) ? authored.authors : [];
  const entities = Array.isArray(marker?.entities) ? marker.entities : Array.isArray(authored?.entities) ? authored.entities : [];

  return {
    page: {
      id: pathname,
      pathname,
      ...(routePattern ? { routePattern } : {}),
      url,
      ...(canonicalUrl ? { canonicalUrl } : {}),
      ...(markdownUrl ? { markdownUrl } : {}),
      ...(language ? { language } : {}),
      ...(version ? { version } : {}),
      ...(versionGroup ? { versionGroup } : {}),
      ...(marker?.versionLinks === true ? { versionLinks: true } : {}),
      // Copy only the declared fields: the marker is authored JSON and may carry extra keys.
      ...(typeof marker?.localeFallback?.requested === 'string'
        ? {
            localeFallback: {
              requested: marker.localeFallback.requested,
              ...(typeof marker.localeFallback.source === 'string' ? { source: marker.localeFallback.source } : {}),
            },
          }
        : {}),
      ...(Array.isArray(marker?.alternates ?? authored?.alternates) ? { alternates: marker?.alternates ?? authored?.alternates } : {}),
      languageSources: {
        ...(language ? { initial: language } : {}),
        ...(declaredLanguage ? { declared: declaredLanguage } : {}),
        ...(renderedLanguage ? { rendered: renderedLanguage } : {}),
        ...(config.site.defaultLocale ? { siteDefault: config.site.defaultLocale } : {}),
      },
      metadata: {
        title,
        ...(description ? { description } : {}),
        ...(image ? { image } : {}),
        ...(canonicalUrl ? { canonicalSource: authoredLink.canonical ? /** @type {const} */ ('authored') : /** @type {const} */ ('inferred') } : {}),
      },
      representations: {
        html: cleanHtml,
        markdown,
        plainText: extractedPlainText ?? documentPlainText(document),
      },
      ...(published || modified ? { dates: { ...(published ? { published } : {}), ...(modified ? { modified } : {}) } } : {}),
      authors: /** @type {import('../../entries/schema.js').EntityReference[]} */ (authors),
      entities: /** @type {import('../../entries/schema.js').SchemaEntity[]} */ (entities),
      directives: {
        index: directive('index', !meta.noindex),
        includeInLlms: directive('includeInLlms', !meta.aeoTokens.has('no-llms')),
        includeInLlmsFull: directive('includeInLlmsFull', !meta.aeoTokens.has('no-llms-full')),
        generateMarkdown: directive('generateMarkdown', !meta.aeoTokens.has('no-dotmd')),
      },
      mdHref,
      title,
      description,
      markdown,
      rendering,
      ...(modified ? { lastModified: modified } : {}),
      aeoTokens: [...meta.aeoTokens],
      ...(extraction ? { extraction } : {}),
      source: {
        kind,
        strategy: markerWins || (rendererWins && markerBody !== undefined) ? 'marker' : authoredWins ? (authored?.strategy ?? 'markdown-route') : rendererWins && authored?.strategy ? authored.strategy : 'rendered',
        ...(sourcePath ? { path: sourcePath } : {}),
        ...(typeof sourceBody === 'string' ? { body: sourceBody, hash: sourceHash } : {}),
      },
      diagnostics: [
        ...rendererDiagnostics,
        ...(typeof marker?.sourceFallback === 'string' && !markerWins
          ? [
              {
                version: /** @type {const} */ (1),
                code: 'authored-source-fallback',
                severity: /** @type {const} */ ('info'),
                // The reason is a fixed slug from the plugin that wrote the marker, never page content.
                message: `The authored source could not be used (${marker.sourceFallback.replace(/[^a-z-]/g, '').slice(0, 40)}); rendered extraction was used.`,
                pathname,
              },
            ]
          : []),
        ...(authoredLink.conflict
          ? [
              {
                version: /** @type {const} */ (1),
                code: 'canonical-conflict',
                severity: /** @type {const} */ ('warning'),
                message: 'Multiple valid authored canonical URLs were found; the configured site canonical was used when available.',
                pathname,
              },
            ]
          : []),
      ],
    },
  };
}

/**
 * The layout a plugin gives the Markdown it converts, applied to a page it could not convert:
 * `# title`, a blank line, the body, the footer lines and a final newline. The heading is left
 * out when the body already has one.
 * @param {string} body @param {string | undefined} title @param {unknown} footer
 */
function frameFallbackMarkdown(body, title, footer) {
  const lines = Array.isArray(footer) && footer.every((line) => typeof line === 'string') ? footer : [];
  const text = body.trimEnd();
  const heading = title && !hasTopLevelHeading(text) ? [`# ${title}`, ''] : [];
  if (!text && heading.length === 0 && lines.length === 0) return body;
  return [...heading, ...(text ? [text] : []), ...lines, ''].join('\n');
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Whether Markdown has a `# ` heading outside fenced code, read as the `markdown-no-h1` audit
 * rule reads it.
 * @param {string} markdown
 */
function hasTopLevelHeading(markdown) {
  let fence = '';
  for (const line of markdown.split('\n')) {
    const match = FENCE.exec(line);
    if (fence) {
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length && match[2].trim() === '') fence = '';
    } else if (match && !(match[1][0] === '`' && match[2].includes('`'))) fence = match[1];
    else if (/^#[ \t]+\S/.test(line)) return true;
  }
  return false;
}

/** @param {Document} document */
function documentPlainText(document) {
  if (!document.body) return '';
  const body = /** @type {HTMLElement} */ (document.body.cloneNode(true));
  for (const element of body.querySelectorAll('script,style,noscript,template,iframe')) {
    element.remove();
  }
  for (const element of body.querySelectorAll('address,article,aside,blockquote,br,dd,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,tr,ul')) {
    element.appendChild(document.createTextNode(' '));
  }
  return (body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {Date | string | undefined} value
 * @returns {string | undefined}
 */
export function toIsoTimestamp(value) {
  if (!value) return undefined;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}
