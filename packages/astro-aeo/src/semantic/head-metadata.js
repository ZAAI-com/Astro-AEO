// @ts-check
// Head metadata: explicit AeoHead tags, missing defaults, Open Graph and Twitter tags, and
// diagnostics for duplicate or conflicting singleton metadata.
import { headTagSources } from '../shared/html/html-head-ranges.js';
import { isRecord } from '../shared/object.js';
import {
  attr,
  diagnostic,
  escapeAttribute,
  escapeText,
  hasMeta,
  hasMetaOrPending,
  hasRel,
  insertBeforeHeadEnd,
  link,
  meta,
  removeElements,
  removeVoidTags,
  resolveUrl,
} from './head-html.js';

/**
 * @param {string} html
 * @param {Record<string, any>} head
 * @param {string | undefined} canonical
 * @param {{ siteUrl: string }} site
 * @param {import('../index.js').Diagnostic[]} diagnostics
 * @param {string} pathname
 */
export function applyExplicitMetadata(html, head, canonical, site, diagnostics, pathname) {
  let output = html;
  const tags = [];
  if (typeof head.title === 'string') {
    output = removeElements(output, 'title', () => true);
    tags.push(`<title>${escapeText(head.title)}</title>`);
  }
  if (typeof head.description === 'string') {
    output = removeVoidTags(
      output,
      'meta',
      (tag) => attr(tag, 'name')?.toLowerCase() === 'description',
    );
    tags.push(meta('name', 'description', head.description));
  }
  if (head.canonical !== undefined && canonical) {
    output = removeVoidTags(output, 'link', (tag) => hasRel(tag, 'canonical'));
    tags.push(link({ rel: 'canonical', href: canonical }));
  }
  if (head.robots !== undefined) {
    output = removeVoidTags(output, 'meta', (tag) => attr(tag, 'name')?.toLowerCase() === 'robots');
    const value = Array.isArray(head.robots) ? head.robots.join(', ') : head.robots;
    if (typeof value === 'string') tags.push(meta('name', 'robots', value));
  }
  if (head.openGraph && typeof head.openGraph === 'object') {
    output = removeVoidTags(output, 'meta', (tag) =>
      Boolean(attr(tag, 'property')?.toLowerCase().startsWith('og:')),
    );
    tags.push(...openGraphTags(head, canonical, site));
  }
  if (head.twitter && typeof head.twitter === 'object') {
    output = removeVoidTags(output, 'meta', (tag) =>
      Boolean(attr(tag, 'name')?.toLowerCase().startsWith('twitter:')),
    );
    tags.push(...twitterTags(head, canonical, site));
  }
  if (Array.isArray(head.hreflang)) {
    output = removeVoidTags(output, 'link', (tag) =>
      Boolean(hasRel(tag, 'alternate') && attr(tag, 'hreflang') !== undefined),
    );
    for (const item of head.hreflang) {
      const href = resolveUrl(item?.href, canonical, site.siteUrl);
      if (href && typeof item?.lang === 'string' && item.lang)
        tags.push(link({ rel: 'alternate', hreflang: item.lang, href }));
    }
  }
  if (Array.isArray(head.feeds)) {
    output = removeVoidTags(output, 'link', (tag) =>
      Boolean(hasRel(tag, 'alternate') && /(?:rss|atom|feed\+json)/i.test(attr(tag, 'type') ?? '')),
    );
    for (const feed of head.feeds) {
      const href = resolveUrl(feed?.href, canonical, site.siteUrl);
      if (href && typeof feed?.type === 'string')
        tags.push(
          link({
            rel: 'alternate',
            type: feed.type,
            href,
            ...(feed.title ? { title: feed.title } : {}),
          }),
        );
    }
  }
  if (head.pagination && typeof head.pagination === 'object') {
    output = removeVoidTags(output, 'link', (tag) => hasRel(tag, 'prev') || hasRel(tag, 'next'));
    const previous = resolveUrl(head.pagination.previous, canonical, site.siteUrl);
    const next = resolveUrl(head.pagination.next, canonical, site.siteUrl);
    if (previous) tags.push(link({ rel: 'prev', href: previous }));
    if (next) tags.push(link({ rel: 'next', href: next }));
  }
  if (head.markdownAlternate !== undefined && head.markdownAlternate !== null) {
    output = removeVoidTags(
      output,
      'link',
      (tag) => hasRel(tag, 'alternate') && attr(tag, 'type')?.toLowerCase() === 'text/markdown',
    );
    const source =
      typeof head.markdownAlternate === 'object' && !(head.markdownAlternate instanceof URL)
        ? head.markdownAlternate
        : { href: head.markdownAlternate };
    const href = resolveUrl(source.href, canonical, site.siteUrl);
    if (href)
      tags.push(
        link({
          rel: 'alternate',
          type: 'text/markdown',
          href,
          ...(source.title ? { title: source.title } : {}),
        }),
      );
  }
  if (head.themeColor !== undefined) {
    output = removeVoidTags(
      output,
      'meta',
      (tag) => attr(tag, 'name')?.toLowerCase() === 'theme-color',
    );
    const colors = Array.isArray(head.themeColor) ? head.themeColor : [head.themeColor];
    for (const color of colors) {
      const entry = typeof color === 'string' ? { color } : color;
      if (entry && typeof entry.color === 'string')
        tags.push(
          `<meta name="theme-color" content="${escapeAttribute(entry.color)}"${entry.media ? ` media="${escapeAttribute(entry.media)}"` : ''}>`,
        );
    }
  }
  const authoredPeople = head.authors;
  if (authoredPeople !== undefined) {
    output = removeVoidTags(output, 'meta', (tag) => attr(tag, 'name')?.toLowerCase() === 'author');
    output = removeVoidTags(output, 'link', (tag) => hasRel(tag, 'author'));
    const authors = Array.isArray(authoredPeople) ? authoredPeople : [authoredPeople];
    for (const author of authors) {
      const value = typeof author === 'string' ? { name: author } : author;
      if (!value || typeof value.name !== 'string') continue;
      tags.push(meta('name', 'author', value.name));
      const url = resolveUrl(value.url, canonical, site.siteUrl);
      if (url) tags.push(link({ rel: 'author', href: url }));
    }
  }
  if (head.locale !== undefined) {
    if (typeof head.locale !== 'string') {
      diagnostics.push(
        diagnostic(
          'aeo-head-locale-invalid',
          'warning',
          'AeoHead locale must be a string.',
          pathname,
        ),
      );
    } else if (!head.openGraph) {
      output = removeVoidTags(
        output,
        'meta',
        (tag) => attr(tag, 'property')?.toLowerCase() === 'og:locale',
      );
      tags.push(meta('property', 'og:locale', head.locale));
    }
  }
  return insertBeforeHeadEnd(output, tags.join(''));
}

/**
 * @param {string} html
 * @param {Record<string, any> | undefined} head
 * @param {import('../index.js').AeoPageRecord} page
 * @param {string | undefined} canonical
 * @param {import('../index.js').MetadataDefaults} defaults
 * @param {{ siteUrl: string }} site
 */
export function fillMissingMetadata(html, head, page, canonical, defaults, site) {
  const output = html;
  const tags = [];
  if (typeof defaults.title === 'string' && headTagSources(output, 'title').length === 0) {
    tags.push(`<title>${escapeText(defaults.title)}</title>`);
  }
  if (typeof defaults.description === 'string' && !hasMeta(output, 'name', 'description')) {
    tags.push(meta('name', 'description', defaults.description));
  }
  if (canonical && !headTagSources(output, 'link').some((tag) => hasRel(tag, 'canonical'))) {
    tags.push(link({ rel: 'canonical', href: canonical }));
  }
  /** @type {Record<string, any>} */
  const configuredOpenGraph = isRecord(defaults.openGraph) ? defaults.openGraph : {};
  const og = {
    title: head?.title ?? configuredOpenGraph.title ?? page.metadata.title ?? defaults.title,
    description:
      head?.description ??
      configuredOpenGraph.description ??
      page.metadata.description ??
      defaults.description,
    url: resolveUrl(configuredOpenGraph.url, canonical, site.siteUrl) ?? canonical,
  };
  for (const [name, value] of Object.entries(og)) {
    if (!value || hasMetaOrPending(output, tags, 'property', `og:${name}`)) continue;
    tags.push(meta('property', `og:${name}`, String(value)));
  }
  if (defaults.robots && !hasMeta(output, 'name', 'robots')) {
    tags.push(
      meta(
        'name',
        'robots',
        Array.isArray(defaults.robots) ? defaults.robots.join(', ') : defaults.robots,
      ),
    );
  }
  if (isRecord(defaults.openGraph)) {
    const generated = openGraphTags(
      {
        openGraph: defaults.openGraph,
        title: defaults.title,
        description: defaults.description,
        locale: defaults.locale,
      },
      canonical,
      site,
    );
    for (const tag of generated) {
      const name = attr(tag, 'property');
      if (name && !hasMetaOrPending(output, tags, 'property', name)) tags.push(tag);
    }
  }
  if (isRecord(defaults.twitter)) {
    const generated = twitterTags(
      {
        twitter: defaults.twitter,
        openGraph: defaults.openGraph,
        title: defaults.title,
        description: defaults.description,
      },
      canonical,
      site,
    );
    for (const tag of generated) {
      const name = attr(tag, 'name');
      if (name && !hasMetaOrPending(output, tags, 'name', name)) tags.push(tag);
    }
  }
  if (defaults.locale && !hasMetaOrPending(output, tags, 'property', 'og:locale')) {
    tags.push(meta('property', 'og:locale', defaults.locale));
  }
  if (defaults.themeColor !== undefined && !hasMeta(output, 'name', 'theme-color')) {
    const colors = Array.isArray(defaults.themeColor) ? defaults.themeColor : [defaults.themeColor];
    for (const color of colors) {
      /** @type {unknown} */
      const value = typeof color === 'string' ? { color } : color;
      if (isRecord(value) && typeof value.color === 'string') {
        tags.push(
          `<meta name="theme-color" content="${escapeAttribute(value.color)}"${typeof value.media === 'string' ? ` media="${escapeAttribute(value.media)}"` : ''}>`,
        );
      }
    }
  }
  if (defaults.author !== undefined && !hasMeta(output, 'name', 'author')) {
    const authors = Array.isArray(defaults.author) ? defaults.author : [defaults.author];
    for (const author of authors) {
      /** @type {unknown} */
      const value = typeof author === 'string' ? { name: author } : author;
      if (!isRecord(value) || typeof value.name !== 'string') continue;
      tags.push(meta('name', 'author', value.name));
      const url = resolveUrl(value.url, canonical, site.siteUrl);
      if (url && !headTagSources(output, 'link').some((tag) => hasRel(tag, 'author'))) {
        tags.push(link({ rel: 'author', href: url }));
      }
    }
  }
  return insertBeforeHeadEnd(output, tags.join(''));
}

/** @param {Record<string, any>} head @param {string | undefined} canonical @param {{ siteUrl: string }} site */
function openGraphTags(head, canonical, site) {
  const graph = head.openGraph;
  const values = [
    ['og:type', graph.type],
    ['og:title', graph.title ?? head.title],
    ['og:description', graph.description ?? head.description],
    ['og:url', resolveUrl(graph.url, canonical, site.siteUrl) ?? canonical],
    ['og:site_name', graph.siteName],
    ['og:locale', head.locale],
  ];
  const tags = values
    .filter(([, value]) => typeof value === 'string')
    .map(([name, value]) => meta('property', name, value));
  const images =
    graph.images === undefined ? [] : Array.isArray(graph.images) ? graph.images : [graph.images];
  for (const image of images) {
    const entry = typeof image === 'string' || image instanceof URL ? { url: image } : image;
    const url = resolveUrl(entry?.url, canonical, site.siteUrl);
    if (!url) continue;
    tags.push(meta('property', 'og:image', url));
    for (const [suffix, value] of [
      ['secure_url', entry.secureUrl],
      ['type', entry.type],
      ['width', entry.width],
      ['height', entry.height],
      ['alt', entry.alt],
    ]) {
      const resolved = suffix === 'secure_url' ? resolveUrl(value, canonical, site.siteUrl) : value;
      if (resolved !== undefined)
        tags.push(meta('property', `og:image:${suffix}`, String(resolved)));
    }
  }
  for (const locale of Array.isArray(graph.localeAlternates) ? graph.localeAlternates : []) {
    if (typeof locale === 'string') tags.push(meta('property', 'og:locale:alternate', locale));
  }
  return tags;
}

/** @param {Record<string, any>} head @param {string | undefined} canonical @param {{ siteUrl: string }} site */
function twitterTags(head, canonical, site) {
  const twitter = head.twitter;
  const firstImage = Array.isArray(head.openGraph?.images)
    ? head.openGraph.images[0]
    : head.openGraph?.images;
  const inheritedImage =
    typeof firstImage === 'object' && !(firstImage instanceof URL) ? firstImage?.url : firstImage;
  const values = {
    card: twitter.card,
    site: twitter.site,
    'site:id': twitter.siteId,
    creator: twitter.creator,
    'creator:id': twitter.creatorId,
    title: twitter.title ?? head.openGraph?.title ?? head.title,
    description: twitter.description ?? head.openGraph?.description ?? head.description,
    image: resolveUrl(twitter.image ?? inheritedImage, canonical, site.siteUrl),
    'image:alt': twitter.imageAlt,
  };
  const tags = Object.entries(values)
    .filter(([, value]) => typeof value === 'string')
    .map(([name, value]) => meta('name', `twitter:${name}`, value));
  if (twitter.player && typeof twitter.player === 'object') {
    const playerUrl = resolveUrl(twitter.player.url, canonical, site.siteUrl);
    const streamUrl = resolveUrl(twitter.player.stream, canonical, site.siteUrl);
    if (playerUrl) tags.push(meta('name', 'twitter:player', playerUrl));
    if (Number.isFinite(twitter.player.width))
      tags.push(meta('name', 'twitter:player:width', String(twitter.player.width)));
    if (Number.isFinite(twitter.player.height))
      tags.push(meta('name', 'twitter:player:height', String(twitter.player.height)));
    if (streamUrl) tags.push(meta('name', 'twitter:player:stream', streamUrl));
  }
  for (const app of Array.isArray(twitter.apps) ? twitter.apps : []) {
    if (!app || !['iphone', 'ipad', 'googleplay'].includes(app.platform)) continue;
    if (typeof app.name === 'string')
      tags.push(meta('name', `twitter:app:name:${app.platform}`, app.name));
    if (typeof app.id === 'string')
      tags.push(meta('name', `twitter:app:id:${app.platform}`, app.id));
    const url = resolveUrl(app.url, canonical, site.siteUrl);
    if (url) tags.push(meta('name', `twitter:app:url:${app.platform}`, url));
  }
  return tags;
}

/**
 * Diagnose ambiguous singleton metadata without copying authored values into
 * findings. Multi-valued families such as images, authors, and alternates are
 * deliberately excluded.
 * @param {string} html
 * @param {string} pathname
 * @returns {import('../index.js').Diagnostic[]}
 */
export function metadataDiagnostics(html, pathname) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  const add = (/** @type {string} */ key, /** @type {string | undefined} */ value) => {
    const values = groups.get(key) ?? [];
    values.push(value ?? '');
    groups.set(key, values);
  };
  for (const _title of headTagSources(html, 'title')) add('title', undefined);
  for (const tag of headTagSources(html, 'link')) {
    if (hasRel(tag, 'canonical')) add('canonical', attr(tag, 'href'));
  }
  for (const tag of headTagSources(html, 'meta')) {
    const name = attr(tag, 'name')?.toLowerCase();
    const property = attr(tag, 'property')?.toLowerCase();
    const key = property ? `property:${property}` : name ? `name:${name}` : undefined;
    // `generator` is legitimately repeated: Astro and a framework on top of it (Starlight) each add one.
    if (
      !key ||
      key === 'name:author' ||
      key === 'name:generator' ||
      key.startsWith('property:og:image') ||
      key === 'property:og:locale:alternate'
    ) {
      continue;
    }
    add(key, attr(tag, 'content'));
  }
  return [...groups.entries()].flatMap(([key, values]) => {
    if (values.length < 2) return [];
    const conflict = new Set(values).size > 1;
    return [
      diagnostic(
        conflict ? 'metadata-conflict' : 'metadata-duplicate',
        'warning',
        conflict
          ? `Conflicting ${key} metadata was found; keep one authored value or let AeoHead own it.`
          : `Duplicate ${key} metadata was found; keep only one authored value.`,
        pathname,
      ),
    ];
  });
}
