// @ts-check
import { htmlTagAttribute, removeHtmlElements } from '../../base/shared/html/html-head-ranges.js';

export const MARKER_SELECTOR = 'script[data-astro-aeo-marker]';
// The marker attribute in page text, in any letter case: the pre-check before stripping, which
// must find every spelling the case-insensitive attribute matcher removes.
export const MARKER_ATTRIBUTE_TEXT = /data-astro-aeo-marker/i;
export const MARKER_MIME = 'application/vnd.astro-aeo+json';
// A marker an ecosystem plugin derived from route data. An authored `<AeoPage>` marker always wins over it.
export const INFERRED_MARKER = 'inferred';
// The component emits source only while this private collection flag is set.
export const COLLECT_FLAG = 'astroAeoCollect';

/**
 * @typedef {object} PageMarker
 * @property {string} [markdown]
 * @property {string} [title]
 * @property {string} [description]
 * @property {string} [image]
 * @property {string} [language]
 * @property {string} [version]
 * @property {string} [versionGroup]
 * @property {import('../../entries/index.js').PageAlternate[]} [alternates]
 * @property {boolean} [versionLinks] Opt-in footer for known version alternatives.
 * @property {{ requested: string; source?: string }} [localeFallback] Untranslated Starlight route facts.
 * @property {string} [sourcePath]
 * @property {'markdown'|'mdx'|'astro'|'cms'|'rendered'|'custom'} [sourceKind]
 * @property {string} [published]
 * @property {string} [lastModified]
 * @property {unknown[]} [authors]
 * @property {unknown[]} [entities]
 * @property {{ index?: boolean; includeInLlms?: boolean; includeInLlmsFull?: boolean; generateMarkdown?: boolean }} [directives]
 * @property {string} [sourceFallback] Why an inferred marker could not supply Markdown; rendered extraction is used.
 * @property {string[]} [fallbackFooter] With `sourceFallback`: the footer lines the plugin appends to the Markdown it
 *   converts. The page model appends them to the rendered output as well and puts `title` above it as the heading.
 * @property {string} [sourceBody] An MDX entry body. Never published as Markdown: only a registered
 *   renderer (such as `astro-aeo/mdx`) may convert it, otherwise the rendered HTML is extracted.
 */

/**
 * @param {Document} document
 * @returns {PageMarker | null}
 */
export function readMarker(document) {
  const el = document.querySelector(`${MARKER_SELECTOR}:not([data-astro-aeo-marker="${INFERRED_MARKER}"])`) ?? document.querySelector(MARKER_SELECTOR);
  if (!el) return null;
  try {
    const parsed = JSON.parse(el.textContent ?? '');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    // Authored content and metadata retain precedence. Ecosystem route facts
    // still fill missing version fields; a true untranslated-route status is
    // independent of which marker supplied the content.
    const inferred = document.querySelector(`${MARKER_SELECTOR}[data-astro-aeo-marker="${INFERRED_MARKER}"]`);
    if (inferred && inferred !== el) {
      try {
        const facts = JSON.parse(inferred.textContent ?? '');
        if (facts && typeof facts === 'object' && !Array.isArray(facts))
          return {
            ...['version', 'versionGroup', 'versionLinks'].reduce(
              (result, key) => {
                if (parsed[key] === undefined && facts[key] !== undefined) result[key] = facts[key];
                return result;
              },
              /** @type {Record<string, any>} */ ({}),
            ),
            ...parsed,
            ...(facts.localeFallback ? { localeFallback: facts.localeFallback } : {}),
          };
      } catch {}
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * @param {Document} document
 * @returns {number} markers removed
 */
export function removeMarkers(document) {
  const found = [...document.querySelectorAll(MARKER_SELECTOR)];
  for (const el of found) el.remove();
  return found.length;
}

/**
 * @param {string} html
 * @returns {string}
 */
export function stripMarkersFromHtml(html) {
  if (!MARKER_ATTRIBUTE_TEXT.test(html)) return html;
  return removeHtmlElements(html, 'script', ({ source }) => htmlTagAttribute(source, 'data-astro-aeo-marker') !== undefined);
}
