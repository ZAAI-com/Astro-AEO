// @ts-check
// Content extraction: selector validation, content-root selection, the cleanup sequence
// (`cleanRoot`) and `extractMarkdown`. The passes `cleanRoot` runs live in sibling files.
import { AeoConfigError } from '../shared/errors.js';
import { KEEP_ATTRIBUTE, matchingElements, NEVER_CONTENT } from './dom.js';
import { normalizeTabPanels } from './tabs.js';
import { removeChrome } from './chrome.js';
import { normalizeCodeBlocks } from './code-blocks.js';
import { normalizeDefinitionLists, normalizeFigures } from './figures.js';
import { isSimpleTable, markTopLevelRawHtml, minimizedHtml } from './raw-html.js';
import { enrichAccessibleNames, resolveUrls, sanitizeRoot } from './sanitize.js';

export { NEVER_CONTENT } from './dom.js';
export { addKeepRule, isSimpleTable } from './raw-html.js';
export { enrichAccessibleNames, resolveUrls, sanitizeRoot } from './sanitize.js';

/**
 * @typedef {object} ExtractionOptions
 * @property {string[]} selectors        Tried in order; the first with matches wins.
 * @property {string[]} removeSelectors  Dropped before conversion.
 * @property {string[]} keepSelectors    Preserved as raw HTML in the Markdown.
 */

/**
 * @typedef {object} ExtractionDiagnostics
 * @property {string} strategy           The winning selector, or the fallback used.
 * @property {number} selectedNodes      Top-level matches converted.
 * @property {number} removedNodes       Elements dropped before conversion.
 * @property {number} [keptHtmlBlocks]   Blocks emitted as raw HTML rather than Markdown.
 * @property {number} inputCharacters
 * @property {number} outputCharacters
 * @property {string} [fallbackReason]
 */

/**
 * @param {Document} probe
 * @param {string} path
 * @param {string[]} selectors
 * @returns {void}
 */
export function assertValidSelectors(probe, path, selectors) {
  for (const selector of selectors) {
    if (typeof selector !== 'string' || selector.trim() === '') {
      throw new AeoConfigError(
        `astro-aeo: ${path} contains an empty selector. Remove it, or replace it with a CSS selector.`,
      );
    }
    try {
      probe.querySelector(selector);
    } catch {
      throw new AeoConfigError(
        `astro-aeo: ${path} contains an invalid CSS selector: ${JSON.stringify(selector)}.`,
      );
    }
  }
}

/**
 * @param {Document} probe
 * @param {string} path
 * @param {Partial<ExtractionOptions> | undefined} extraction
 */
export function assertValidExtractionOptions(probe, path, extraction) {
  if (!extraction) return;
  for (const key of /** @type {const} */ (['selectors', 'removeSelectors', 'keepSelectors'])) {
    const value = extraction[key];
    if (value === undefined) continue;
    if (!Array.isArray(value)) {
      throw new AeoConfigError(`astro-aeo: ${path}.${key} must be an array of CSS selectors.`);
    }
    if (value.length > 0) assertValidSelectors(probe, `${path}.${key}`, value);
  }
}

/**
 * Drop matches that repeat as items of one list: two or more matches whose
 * item boxes share a parent, like a grid of `<article>` cards or a `<ul>` of
 * `<li><article>` teasers. An item box climbs through wrappers that hold
 * nothing else, so a card inside its own grid cell or list item still counts.
 * A lone article next to such a grid, such as a post above its related posts,
 * is kept.
 * @param {Element[]} matches top-level matches, in document order
 * @returns {Element[]}
 */
function withoutRepeatedItems(matches) {
  if (matches.length < 2) return matches;
  const containers = matches.map((element) => {
    let item = element;
    while (item.parentElement && item.parentElement.children.length === 1)
      item = item.parentElement;
    return item.parentElement;
  });
  return matches.filter((_, index) => {
    const container = containers[index];
    return !container || containers.filter((other) => other === container).length < 2;
  });
}

/**
 * @param {Document} document
 * @param {string[]} selectors
 * @param {string[]} [removeSelectors]
 * @returns {{ roots: Element[]; strategy: string; fallbackReason: string | undefined }}
 */
export function selectContentRoots(document, selectors, removeSelectors = []) {
  const forbidden = [...NEVER_CONTENT, ...removeSelectors].join(',');
  for (const selector of selectors) {
    const matches = [...document.querySelectorAll(selector)].filter(
      (element) => !element.matches(forbidden) && !element.closest(forbidden),
    );
    if (matches.length === 0) continue;
    const topLevel = matches.filter(
      (el) => !matches.some((other) => other !== el && other.contains(el)),
    );
    const roots = withoutRepeatedItems(topLevel);
    // Only a card grid matched, such as a listing of <article> teasers: it is part
    // of the page, not the page, so a broader selector decides.
    if (roots.length === 0) continue;
    return { roots, strategy: selector, fallbackReason: undefined };
  }

  const reason = selectors.length
    ? `no element matched ${selectors.map((s) => JSON.stringify(s)).join(', ')}`
    : 'no selectors configured';

  if (document.body && document.body.childNodes.length > 0 && !document.body.closest(forbidden)) {
    return { roots: [document.body], strategy: 'body', fallbackReason: reason };
  }
  const root = document.documentElement ?? /** @type {any} */ (document);
  return {
    roots: [root],
    strategy: 'document',
    fallbackReason: `${reason}, and no populated <body> element`,
  };
}

/**
 * @param {Element} root
 * @param {{ removeSelectors: string[]; keepSelectors: string[] }} options
 * @returns {number} elements removed
 */
export function cleanRoot(root, { removeSelectors, keepSelectors }) {
  let removed = 0;
  for (const selector of [...NEVER_CONTENT, ...removeSelectors]) {
    if (root.matches(selector)) {
      root.replaceChildren();
      return removed + 1;
    }
    for (const el of matchingElements(root, selector)) {
      if (el === root) continue;
      el.remove();
      removed++;
    }
  }
  for (const selector of keepSelectors) {
    for (const el of matchingElements(root, selector)) el.setAttribute(KEEP_ATTRIBUTE, '');
  }
  removed += normalizeTabPanels(root, removeSelectors);
  // Inactive tabs are reading content, including nested panels and their images.
  // Keep selector matching above sees the authored attributes; only the panels'
  // own hiding flags are neutralized before chrome and theme-image cleanup.
  for (const panel of matchingElements(root, '[role="tabpanel"]')) {
    panel.removeAttribute('hidden');
    if (panel.getAttribute('aria-hidden') === 'true') panel.removeAttribute('aria-hidden');
  }
  removed += removeChrome(root);
  sanitizeRoot(root);
  normalizeCodeBlocks(root);
  normalizeFigures(root);
  normalizeDefinitionLists(root);
  const unmarked = (/** @type {Element} */ el) => !el.hasAttribute(KEEP_ATTRIBUTE);
  // Markdown has no syntax for audio or video, so their sources survive as HTML.
  markTopLevelRawHtml(
    root,
    'table, video, audio',
    (el) => unmarked(el) && (el.localName !== 'table' || !isSimpleTable(el)),
  );
  return removed;
}

/**
 * @param {Document} document
 * @param {ExtractionOptions} options
 * @param {import('turndown')} td
 * @param {{ baseUrl?: string }} [context]  `baseUrl` absolutizes relative links.
 * @returns {{ markdown: string; diagnostics: ExtractionDiagnostics }}
 */
export function extractMarkdown(document, options, td, context = {}) {
  const inputCharacters = document.documentElement?.outerHTML?.length ?? 0;
  const { roots, strategy, fallbackReason } = selectContentRoots(
    document,
    options.selectors,
    options.removeSelectors,
  );

  let removedNodes = 0;
  let keptHtmlBlocks = 0;
  const parts = roots.map((root) => {
    removedNodes += cleanRoot(root, options);
    enrichAccessibleNames(root);
    if (context.baseUrl) resolveUrls(root, context.baseUrl);
    keptHtmlBlocks += matchingElements(root, `[${KEEP_ATTRIBUTE}]`).filter(
      (el) => el === root || !el.parentElement?.closest(`[${KEEP_ATTRIBUTE}]`),
    ).length;
    if (root.getAttribute(KEEP_ATTRIBUTE) !== null) {
      root.removeAttribute(KEEP_ATTRIBUTE);
      for (const nested of root.querySelectorAll(`[${KEEP_ATTRIBUTE}]`)) {
        nested.removeAttribute(KEEP_ATTRIBUTE);
      }
      return minimizedHtml(root);
    }
    // Turndown converts only an Element's children. Wrap a clone so selected
    // links and images keep their semantics without serializing and reparsing
    // the entire subtree. Keep the source tree intact for other roots' labels.
    const wrapper = document.createElement('div');
    wrapper.appendChild(root.cloneNode(true));
    // Cleanup can leave adjacent text nodes; reparsing used to merge them.
    wrapper.normalize();
    return td.turndown(wrapper).trim();
  });

  const markdown = parts.filter(Boolean).join('\n\n');
  return {
    markdown,
    diagnostics: {
      strategy,
      selectedNodes: roots.length,
      removedNodes,
      keptHtmlBlocks,
      inputCharacters,
      outputCharacters: markdown.length,
      fallbackReason,
    },
  };
}
