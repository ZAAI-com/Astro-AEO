// @ts-check
// Shared pieces of head enrichment: the marker constants and the small tag, attribute,
// escaping and diagnostic helpers. A leaf, so `head.js` can re-export the constants
// without a cycle.
import { stableCanonical } from '../shared/html/canonical.js';
import {
  headTagSources,
  htmlTagAttribute,
  insertIntoHead,
  removeHeadTags,
} from '../shared/html/html-head-ranges.js';

export const HEAD_MARKER_MIME = 'application/vnd.astro-aeo-head+json';
export const HEAD_MARKER_ATTRIBUTE = 'data-astro-aeo-head';
export const MANAGED_GRAPH_ATTRIBUTE = 'data-astro-aeo-graph';

/** @param {string} html @param {string} tag @param {(tag: string) => boolean} predicate */
export function removeVoidTags(html, tag, predicate) {
  return removeHeadTags(html, tag, predicate);
}

/** @param {string} html @param {string} tag @param {(tag: string) => boolean} predicate */
export function removeElements(html, tag, predicate) {
  return removeHeadTags(html, tag, predicate, true);
}

/** @param {string} html @param {string} addition */
export function insertBeforeHeadEnd(html, addition) {
  return insertIntoHead(html, addition);
}

/** @param {unknown} value @param {string | undefined} canonical @param {string} site */
export function resolveUrl(value, canonical, site) {
  return stableCanonical(value, canonical ?? stableCanonical(site));
}

/** @param {string} tag @param {string} relation */
export function hasRel(tag, relation) {
  return (attr(tag, 'rel') ?? '').split(/\s+/).some((token) => token.toLowerCase() === relation);
}

/** @param {string} html @param {'name'|'property'} attribute @param {string} value */
export function hasMeta(html, attribute, value) {
  return headTagSources(html, 'meta').some(
    (tag) => attr(tag, attribute)?.toLowerCase() === value.toLowerCase(),
  );
}

/** @param {string} html @param {string[]} pending @param {'name'|'property'} attribute @param {string} value */
export function hasMetaOrPending(html, pending, attribute, value) {
  return (
    hasMeta(html, attribute, value) ||
    pending.some(
      (tag) => /^<meta\b/i.test(tag) && attr(tag, attribute)?.toLowerCase() === value.toLowerCase(),
    )
  );
}

/** @param {string} tag @param {string} name */
export function attr(tag, name) {
  return htmlTagAttribute(tag, name);
}

/** @param {string} tag @param {string} name */
export function hasBooleanAttribute(tag, name) {
  return htmlTagAttribute(tag, name) !== undefined;
}

/** @param {'name'|'property'} attribute @param {string} name @param {string} content */
export function meta(attribute, name, content) {
  return `<meta ${attribute}="${escapeAttribute(name)}" content="${escapeAttribute(content)}">`;
}

/** @param {Record<string, string>} attributes */
export function link(attributes) {
  return `<link ${Object.entries(attributes)
    .map(([name, value]) => `${name}="${escapeAttribute(value)}"`)
    .join(' ')}>`;
}

/** @param {unknown} value */
export function escapeAttribute(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** @param {unknown} value */
export function escapeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** @param {string} code @param {'info'|'warning'|'error'} severity @param {string} message @param {string} pathname */
export function diagnostic(code, severity, message, pathname) {
  return { version: /** @type {const} */ (1), code, severity, message, pathname };
}
