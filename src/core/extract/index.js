// @ts-check
import { AeoConfigError } from '../../shared/errors.js';

export const NEVER_CONTENT = ['script', 'style', 'noscript', 'iframe', 'head', 'meta', 'base', 'link'];

const KEEP_ATTRIBUTE = 'data-astro-aeo-keep';
const TAB_LABEL_ATTRIBUTE = 'data-astro-aeo-tab-label';

/**
 * Interface chrome with no reading value: copy buttons (disclosure toggles
 * stay, since their label is often an FAQ question), icons, decorative
 * elements hidden from assistive technology, and inert templates.
 */
const CHROME_SELECTOR = 'button:not([aria-expanded]):not([aria-controls]), svg, template, [hidden], [aria-hidden="true"]';

/**
 * Inline elements whose `aria-hidden="true"` text may be a meaningful glyph
 * (a `→` between two values, a `·` between counts, a `├──` tree
 * prefix) rather than decoration.
 */
const GLYPH_ELEMENTS = new Set([
  'span', 'i', 'b', 'em', 'strong', 'small', 'abbr', 'kbd', 'sup', 'sub', 'mark', 'time', 's', 'u', 'q',
  'cite',
]);

/** Glyphs inside these stay decorative: link arrows, button icons, code prompts. */
const GLYPH_EXCLUDED_ANCESTORS = 'a, button, summary, label, pre, code';

/**
 * Separators worth keeping between two runs of text: arrows, middle dots and
 * bullets, bars and slashes, dashes, guillemets and angle quotes, and colons.
 * Emoji, stars, check marks and close glyphs are deliberately absent: they
 * usually pair with visually hidden text that already says the same thing.
 */
const SEPARATOR_GLYPH =
  /^[\u2190-\u21ff\u27f0-\u27ff\u2900-\u297f\u00b7\u2022\u2219\u22c5\u2027|\/\u00a6\u2013\u2014\u2015\u00ab\u00bb\u2039\u203a<>:]+$/u;
const ARROW_GLYPH = /^[\u2190-\u21ff\u27f0-\u27ff\u2900-\u297f]+$/u;
/** Box-drawing tree prefixes such as `│   ├──`. */
const BOX_DRAWING_GLYPH = /^[\u2500-\u257f \u00a0]+$/u;
const MAX_SEPARATOR_LENGTH = 4;
const MAX_BOX_DRAWING_LENGTH = 64;
/** Ordinary and no-break spaces around a glyph. */
const GLYPH_PADDING = /^[ \t\n\r\f\u00a0]+|[ \t\n\r\f\u00a0]+$/g;

/** Elements that end an inline run of text, alongside `<br>`. */
const RUN_BOUNDARIES = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'caption', 'dd', 'details', 'dialog', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
  'hgroup', 'hr', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

/**
 * Attributes a raw HTML block may keep. Everything else (classes, ids,
 * `data-*`, framework scoping attributes) is presentation and is dropped.
 */
const RAW_HTML_ATTRIBUTES = new Set([
  'href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'scope', 'headers', 'datetime', 'lang',
  'aria-label', 'poster', 'type',
]);

/**
 * Container blocks flattened inside a caption or a definition term, so the
 * emphasis or bold run built around them stays on one line. Lists, code,
 * tables and rules keep their own Turndown rules and stay blocks.
 */
const INLINE_BLOCKS = 'address, article, aside, blockquote, div, footer, h1, h2, h3, h4, h5, h6, header, hgroup, p, section';

/** Cell content a GFM pipe table cannot represent on one line. */
const TABLE_BLOCK_CONTENT = 'p, ul, ol, pre, blockquote, table, h1, h2, h3, h4, h5, h6, hr, dl, figure';

/**
 * @typedef {object} ExtractionOptions
 * @property {string[]} selectors        Tried in order; the first with matches wins.
 * @property {string[]} removeSelectors  Dropped before conversion.
 * @property {string[]} keepSelectors    Preserved as raw HTML in the Markdown.
 */

const URL_ATTRIBUTES = [
  ['a[href]', 'href'],
  ['area[href]', 'href'],
  ['img[src]', 'src'],
  ['source[src]', 'src'],
  ['video[src]', 'src'],
  ['audio[src]', 'src'],
  ['video[poster]', 'poster'],
  ['object[data]', 'data'],
];
const ACTIVE_URL_ATTRIBUTES = ['href', 'src', 'data', 'poster', 'action', 'formaction', 'xlink:href'];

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
    while (item.parentElement && item.parentElement.children.length === 1) item = item.parentElement;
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
    const topLevel = matches.filter((el) => !matches.some((other) => other !== el && other.contains(el)));
    const roots = withoutRepeatedItems(topLevel);
    // Only a card grid matched, such as a listing of <article> teasers: it is part
    // of the page, not the page, so a broader selector decides.
    if (roots.length === 0) continue;
    return { roots, strategy: selector, fallbackReason: undefined };
  }

  const reason = selectors.length
    ? `no element matched ${selectors.map((s) => JSON.stringify(s)).join(', ')}`
    : 'no selectors configured';

  if (
    document.body &&
    document.body.childNodes.length > 0 &&
    !document.body.closest(forbidden)
  ) {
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
 * Return matching descendants and the root itself when it matches. Native
 * `querySelectorAll()` deliberately excludes the root, which otherwise makes
 * selected links, images, and preserved roots behave differently from children.
 *
 * @param {Element} root
 * @param {string} selector
 * @returns {Element[]}
 */
function matchingElements(root, selector) {
  return [
    ...(root.matches(selector) ? [root] : []),
    ...root.querySelectorAll(selector),
  ];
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
  markTopLevelRawHtml(root, 'table, video, audio', (el) =>
    unmarked(el) && (el.localName !== 'table' || !isSimpleTable(el)));
  return removed;
}

/**
 * Render ARIA tab panels as labelled sections. Only an unambiguous relationship
 * to a real tab in a tablist supplies a label; ordinary hidden ancestors and
 * descendants still pass through chrome removal. Labels are read before
 * removing controls, including when a panel is itself the selected root.
 *
 * @param {Element} root
 * @param {string[]} removeSelectors
 * @returns {number}
 */
function normalizeTabPanels(root, removeSelectors) {
  const panels = matchingElements(root, '[role="tabpanel"]');
  if (!panels.length) return 0;
  const forbidden = [...NEVER_CONTENT, ...removeSelectors].join(',');
  /** @type {Map<string, Element | null>} */
  const ids = new Map();
  for (const element of root.ownerDocument.querySelectorAll('[id]')) {
    if (element.id) ids.set(element.id, ids.has(element.id) ? null : element);
  }
  const tabs = [...root.ownerDocument.querySelectorAll('[role="tab"]')].filter((tab) =>
    tab.closest('[role="tablist"]') && !tab.closest(forbidden));
  const tabSet = new Set(tabs);
  /** @type {Map<string, Element[]>} */
  const controls = new Map();
  for (const tab of tabs) {
    for (const id of attributeIds(tab, 'aria-controls')) {
      const entries = controls.get(id) ?? [];
      entries.push(tab);
      controls.set(id, entries);
    }
  }
  /** @type {Set<Element>} */
  const usedTabs = new Set();
  for (const panel of panels) {
    if (panel.id && ids.get(panel.id) !== panel) continue;
    const labelledTabs = attributeIds(panel, 'aria-labelledby')
      .map((id) => ids.get(id)).filter((tab) => tab && tabSet.has(tab));
    const candidates = new Set([...labelledTabs, ...(controls.get(panel.id) ?? [])]);
    if (candidates.size !== 1) continue;
    const tab = /** @type {Element} */ ([...candidates][0]);
    const controlledIds = attributeIds(tab, 'aria-controls');
    if (controlledIds.length && !controlledIds.includes(panel.id)) continue;
    // A nested widget cannot borrow its outer widget's controls.
    if (tab.closest('[role="tabpanel"]') !== panel.parentElement?.closest('[role="tabpanel"]')) continue;
    // Match exclusions on the attached tab, so selectors that depend on an
    // ancestor (`.tabs .private`) still apply, then drop the same descendants
    // from a clone. Both trees list descendants in the same order.
    const excluded = new Set(tab.querySelectorAll(
      `${forbidden}, svg, [hidden], [aria-hidden="true"], [role="tablist"], [role="tabpanel"]`,
    ));
    const clone = /** @type {Element} */ (tab.cloneNode(true));
    const originals = [...tab.querySelectorAll('*')];
    for (const [index, element] of [...clone.querySelectorAll('*')].entries()) {
      if (excluded.has(originals[index])) element.remove();
    }
    // Accessible-name order: aria-labelledby, aria-label, then content.
    const labelledBy = attributeIds(tab, 'aria-labelledby')
      .map((id) => ids.get(id))
      .filter((element) => element && !element.closest(forbidden))
      .map((element) => element?.textContent ?? '').join(' ').trim();
    const label = (labelledBy || (tab.getAttribute('aria-label') ?? '').trim() || clone.textContent || '')
      .replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const paragraph = root.ownerDocument.createElement('p');
    const strong = root.ownerDocument.createElement('strong');
    strong.setAttribute(TAB_LABEL_ATTRIBUTE, '');
    strong.textContent = label;
    paragraph.appendChild(strong);
    panel.prepend(paragraph);
    panel.removeAttribute('hidden');
    panel.removeAttribute('aria-hidden');
    usedTabs.add(tab);
  }
  let removed = 0;
  for (const list of matchingElements(root, '[role="tablist"]')) {
    const ownTabs = [...list.querySelectorAll('[role="tab"]')].filter((tab) =>
      tab.closest('[role="tablist"]') === list);
    if (list !== root && ownTabs.length && ownTabs.every((tab) => usedTabs.has(tab))) {
      list.remove();
      removed++;
    }
  }
  return removed;
}

/** @param {Element} element @param {string} name @returns {string[]} */
function attributeIds(element, name) {
  return (element.getAttribute(name) ?? '').trim().split(/\s+/).filter(Boolean);
}

/**
 * Removes interface chrome in two passes. The first removes everything except
 * `aria-hidden` glyph candidates, so a following Copy button or `Copied` label
 * cannot pass for neighbouring text. The second keeps a candidate only where
 * it reads as content and removes the rest.
 *
 * @param {Element} root @returns {number}
 */
function removeChrome(root) {
  let removed = 0;
  /** @type {Set<Node>} */
  const glyphs = new Set();
  for (const el of matchingElements(root, CHROME_SELECTOR)) {
    if (el === root || !el.isConnected) continue;
    // A hidden wrapper around a described image still carries content.
    if (el.localName !== 'svg' && hasDescribedImage(el)) continue;
    if (isGlyphCandidate(el)) {
      glyphs.add(el);
      continue;
    }
    el.remove();
    removed++;
  }
  for (const node of [...glyphs]) {
    const el = /** @type {Element} */ (node);
    if (!el.isConnected) continue;
    const text = keptGlyphText(el, root, glyphs);
    if (text === undefined) {
      el.remove();
      removed++;
      continue;
    }
    const replacement = el.ownerDocument.createTextNode(text);
    glyphs.add(replacement);
    el.replaceWith(replacement);
  }
  return removed;
}

/**
 * An inline `aria-hidden="true"` element holding only a separator or a
 * box-drawing run, outside links, controls and code.
 *
 * @param {Element} el @returns {boolean}
 */
function isGlyphCandidate(el) {
  if (el.getAttribute('aria-hidden') !== 'true' || el.hasAttribute('hidden')) return false;
  if (!GLYPH_ELEMENTS.has(el.localName) || el.children.length > 0) return false;
  if (el.closest(GLYPH_EXCLUDED_ANCESTORS)) return false;
  const text = trimGlyph(el.textContent ?? '');
  const length = [...text].length;
  return (SEPARATOR_GLYPH.test(text) && length <= MAX_SEPARATOR_LENGTH)
    || (BOX_DRAWING_GLYPH.test(text) && text.length > 0 && length <= MAX_BOX_DRAWING_LENGTH);
}

/**
 * The text a glyph candidate is unwrapped to, or `undefined` when it is
 * decoration. A separator needs text before and after it in the same inline
 * run and is padded with spaces, since its spacing usually came from CSS. A
 * box-drawing prefix needs text after it and keeps its indentation. An arrow right
 * after a link decorates that link.
 *
 * @param {Element} el
 * @param {Element} root
 * @param {Set<Node>} glyphs  Candidates and unwrapped glyphs, never neighbour text.
 * @returns {string | undefined}
 */
function keptGlyphText(el, root, glyphs) {
  const raw = el.textContent ?? '';
  const text = trimGlyph(raw);
  const after = runNeighbourText(el, root, glyphs, true);
  if (!after) return undefined;
  // Turndown collapses ordinary spaces, which would flatten nested tree rows;
  // no-break spaces keep each prefix at its depth.
  if (BOX_DRAWING_GLYPH.test(text)) return `${raw.replace(/[ \u00a0]+$/u, '').replace(/ /g, '\u00a0')} `;
  const before = runNeighbourText(el, root, glyphs, false);
  if (!before) return undefined;
  if (ARROW_GLYPH.test(text) && before.parentElement?.closest('a')) return undefined;
  // A colon attaches to the label before it, as in running text.
  return text === ':' ? `${text} ` : ` ${text} `;
}

/** @param {string} text @returns {string} */
function trimGlyph(text) {
  return text.replace(GLYPH_PADDING, '');
}

/**
 * The nearest non-whitespace text node before or after `el` in its inline
 * run: a sibling walk that climbs only through inline parents and stops at a
 * block element or `<br>`. Document order comes from the sibling links alone,
 * since linkedom's `compareDocumentPosition` compares depth, not position.
 *
 * @param {Element} el
 * @param {Element} root
 * @param {Set<Node>} glyphs
 * @param {boolean} forward
 * @returns {Text | undefined}
 */
function runNeighbourText(el, root, glyphs, forward) {
  for (let node = /** @type {Element} */ (el); node !== root; ) {
    for (let sibling = forward ? node.nextSibling : node.previousSibling; sibling;
      sibling = forward ? sibling.nextSibling : sibling.previousSibling) {
      const found = runText(sibling, glyphs, forward);
      if (found === null) return undefined;
      if (found) return found;
    }
    const parent = node.parentElement;
    if (!parent || RUN_BOUNDARIES.has(parent.localName)) return undefined;
    node = parent;
  }
  return undefined;
}

/**
 * The first non-whitespace text node inside `node` in walk order, `null` when
 * the run ends inside it, or `undefined` when it holds no text.
 *
 * @param {Node} node
 * @param {Set<Node>} glyphs
 * @param {boolean} forward
 * @returns {Text | null | undefined}
 */
function runText(node, glyphs, forward) {
  if (glyphs.has(node)) return undefined;
  if (node.nodeType === 3) return trimGlyph(node.nodeValue ?? '') ? /** @type {Text} */ (node) : undefined;
  if (node.nodeType !== 1) return undefined;
  if (RUN_BOUNDARIES.has(/** @type {Element} */ (node).localName)) return null;
  const children = [...node.childNodes];
  if (!forward) children.reverse();
  for (const child of children) {
    const found = runText(child, glyphs, forward);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** @param {Element} el @returns {boolean} */
function hasDescribedImage(el) {
  return matchingElements(el, 'img').some((image) => (image.getAttribute('alt') ?? '').trim());
}

/** A dark-mode display utility, with stacked variants and `!` modifiers. */
const DARK_SHOWN =
  /(?:^|\s)(?:[\w-]+:)*dark:(?:[\w-]+:)*!?(?:block|inline(?:-block|-flex|-grid|-table)?|flex|grid|contents|flow-root|list-item|table(?:-[a-z-]+)?)!?(?=\s|$)/;

/** Marks an image whose Markdown needs a trailing space before inline content. */
const GAP_ATTRIBUTE = 'data-astro-aeo-gap';

/**
 * Whether an image is an alternate state on its path to the figure: hidden
 * from assistive technology, `[hidden]`, Starlight's `light:sl-hidden`, or a
 * bare `hidden` shown only in dark mode.
 *
 * @param {Element} image
 * @param {Element} figure
 */
function isAlternateImage(image, figure) {
  for (let el = /** @type {Element | null} */ (image); el && el !== figure; el = el.parentElement) {
    const className = el.getAttribute('class') ?? '';
    if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden')) return true;
    if (/(?:^|\s)light:sl-hidden(?=\s|$)/.test(className)) return true;
    if (/(?:^|\s)!?hidden!?(?=\s|$)/.test(className) && DARK_SHOWN.test(className)) return true;
  }
  return false;
}

/** File extensions a code window's caption may name, mapped to fence languages. */
const CAPTION_LANGUAGES = new Map([
  ['html', 'html'], ['htm', 'html'], ['css', 'css'], ['js', 'js'], ['mjs', 'js'], ['cjs', 'js'],
  ['ts', 'ts'], ['tsx', 'tsx'], ['jsx', 'jsx'], ['json', 'json'], ['md', 'md'], ['mdx', 'mdx'],
  ['yml', 'yaml'], ['yaml', 'yaml'], ['toml', 'toml'], ['sh', 'sh'], ['bash', 'bash'], ['zsh', 'zsh'],
  ['rb', 'ruby'], ['py', 'python'], ['astro', 'astro'], ['svelte', 'svelte'], ['vue', 'vue'],
  ['xml', 'xml'], ['liquid', 'liquid'],
]);

/**
 * A caption that is a filename, alone or before a parenthetical or colon, such
 * as `index.html (what most bots see)`. Prose that opens with a name like
 * `Next.js build output` is not one.
 */
const CAPTION_FILENAME = /^(?:[\w.-]+\/)*[\w-][\w.-]*\.([a-z0-9]{1,10})(?=$|\s*[(:])/i;
/** Inferred languages that name no syntax and so leave the fence bare. */
const PLAIN_LANGUAGES = new Set(['plaintext', 'text', 'txt', 'plain']);
const FENCE_LANGUAGE = /^[\w+#.-]{1,32}$/;

/**
 * @param {Element} el
 * @param {string} prefix
 */
function classLanguage(el, prefix) {
  for (const name of el.classList ?? []) {
    if (name.startsWith(prefix) && name.length > prefix.length) return name.slice(prefix.length);
  }
  return '';
}

/**
 * Shape `pre > code` blocks for Turndown's fenced rule, which reads only a
 * `language-*` class on a `code` that is the first child. Highlighters put the
 * language elsewhere (Shiki and Expressive Code on `data-language`, Prism on
 * `lang-*` or the `pre`), and code windows name the file in a caption. Kept raw
 * HTML is left byte-stable.
 *
 * @param {Element} root
 */
function normalizeCodeBlocks(root) {
  for (const pre of matchingElements(root, 'pre')) {
    const code = pre.firstElementChild;
    if (code?.localName !== 'code' || pre.closest(`[${KEEP_ATTRIBUTE}]`)) continue;
    // Browsers ignore the newline after <pre>; without the text node the block fences.
    while (pre.firstChild !== code && pre.firstChild?.nodeType === 3 && !(pre.firstChild.textContent ?? '').trim()) {
      pre.firstChild.remove();
    }
    // Expressive Code renders each line as a block with no newline between them.
    const lines = [...code.children].filter((line) => line.classList?.contains('ec-line'));
    for (const line of lines.slice(1)) code.insertBefore(code.ownerDocument.createTextNode('\n'), line);
    if (classLanguage(code, 'language-')) continue;
    let language = classLanguage(code, 'lang-') || classLanguage(pre, 'language-') || classLanguage(pre, 'lang-') ||
      code.getAttribute('data-language') || pre.getAttribute('data-language') || '';
    if (!language) {
      const figure = pre.closest('figure');
      const caption = figure && [...figure.querySelectorAll('figcaption')].find((el) => el.closest('figure') === figure);
      if (caption && [...figure.querySelectorAll('pre')].filter((el) => el.closest('figure') === figure).length === 1) {
        const match = CAPTION_FILENAME.exec((caption.textContent ?? '').trim());
        language = (match && CAPTION_LANGUAGES.get(match[1].toLowerCase())) || '';
      }
    }
    language = language.trim().toLowerCase();
    if (!language || PLAIN_LANGUAGES.has(language) || !FENCE_LANGUAGE.test(language)) continue;
    code.classList.add(`language-${language}`);
  }
}

/**
 * Separate adjacent styled elements that have no source space (chart legends,
 * slider labels). Code and, in image figures, captions keep their spacing.
 * Images are marked for the gap rule instead of receiving a text node, which
 * Turndown would hoist out of inline ancestors as leading whitespace.
 *
 * @param {Element} figure
 * @param {boolean} hasImages
 */
function spaceFigure(figure, hasImages) {
  const document = figure.ownerDocument;
  const skip = hasImages ? 'pre, code, kbd, samp, figcaption' : 'pre, code, kbd, samp';
  for (const parent of [figure, ...figure.querySelectorAll('*')]) {
    if (parent.closest(skip)) continue;
    for (const child of [...parent.children]) {
      const next = child.nextSibling;
      if (next?.nodeType !== 1) continue;
      const nextEl = /** @type {Element} */ (next);
      const image = child.localName === 'img' ? child
        : child.localName === 'picture' ? child.querySelector('img') : null;
      if (image) {
        if (accessibleName(image) && (isImageLike(nextEl) ||
            (!BLOCK_NEIGHBOURS.has(nextEl.localName) && (nextEl.textContent ?? '').trim()))) {
          image.setAttribute(GAP_ATTRIBUTE, '');
        }
        continue;
      }
      const nextText = (nextEl.textContent ?? '').trim();
      if ((child.textContent ?? '').trim() && nextText && !CLOSING_PUNCTUATION.test(nextText)) {
        parent.insertBefore(document.createTextNode(' '), next);
      }
    }
  }
}

/** Block elements that already separate from a preceding image. */
const BLOCK_NEIGHBOURS = new Set([
  'address', 'article', 'aside', 'blockquote', 'div', 'dl', 'figcaption', 'figure', 'footer', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'ol', 'p', 'pre', 'section', 'table', 'ul',
]);

/** @param {Element} el */
function isImageLike(el) {
  return el.localName === 'img' || (el.localName === 'picture' && Boolean(el.querySelector('img')));
}

/**
 * Rewrite figures into ordinary blocks so images become `![alt](src)` and the
 * caption becomes an emphasized line, instead of a raw HTML dump.
 *
 * @param {Element} root
 */
function normalizeFigures(root) {
  const document = root.ownerDocument;
  for (const figure of matchingElements(root, 'figure').reverse()) {
    let images = [...figure.querySelectorAll('img')].filter((image) => image.closest('figure') === figure);
    // Responsive light/dark screenshots and inactive switcher frames are
    // alternate states of one subject: drop them while a shown image remains.
    if (images.length > 1) {
      const shown = images.filter((image) => !isAlternateImage(image, figure));
      if (shown.length && shown.length < images.length) {
        for (const image of images) if (!shown.includes(image)) image.remove();
        images = shown;
      }
    }
    if (!figure.querySelector('table')) spaceFigure(figure, images.length > 0);
    if (!images.length && !(figure.textContent ?? '').trim()) {
      const label = (figure.getAttribute('aria-label') ??
        figure.querySelector('[aria-label]')?.getAttribute('aria-label') ?? '').trim();
      if (label) figure.appendChild(document.createTextNode(label));
    }
    for (const caption of [...figure.querySelectorAll('figcaption')]) {
      if (caption.closest('figure') !== figure) continue;
      const paragraph = document.createElement('p');
      const emphasis = document.createElement('em');
      emphasis.innerHTML = caption.innerHTML;
      inlineBlocks(emphasis);
      paragraph.appendChild(emphasis);
      if ((caption.textContent ?? '').trim()) caption.replaceWith(paragraph);
      else caption.remove();
    }
    if (figure === root) continue;
    replaceTag(figure, 'div');
  }
}

/**
 * Surround block-level children with spaces and flatten them to inline spans,
 * so one Markdown emphasis or bold run survives conversion instead of being
 * split by Turndown's blank-line replacement for blocks.
 *
 * @param {Element} el
 */
function inlineBlocks(el) {
  const document = el.ownerDocument;
  for (const block of [...el.querySelectorAll(INLINE_BLOCKS)]) {
    block.before(document.createTextNode(' '));
    block.after(document.createTextNode(' '));
    replaceTag(block, 'span');
  }
}

/** Text that attaches to the word before it, so no separating space goes in front. */
const CLOSING_PUNCTUATION = /^[.,:;!?)\]}]/;

/** Blocks moved out of a definition term instead of being bolded. */
const TERM_BLOCKS = 'ul, ol, pre, table, blockquote';

/** Inline tags that often split one word, such as a drop cap in `<b>S</b>tatus`. */
const IN_WORD_TAGS = new Set(['a', 'abbr', 'b', 'code', 'em', 'i', 'mark', 's', 'small', 'strong', 'sub', 'sup', 'u']);

/**
 * Space term parts that CSS lays out apart, such as a step number badge in
 * `<span>1</span>Configure`, which would otherwise read "1Configure".
 *
 * @param {Element} strong
 */
function spaceTermParts(strong) {
  for (const node of [...strong.childNodes]) spaceAdjacentParts(node, false);
}

/**
 * Insert one space between a node and its next sibling when their texts touch
 * and the tags say CSS lays them out apart. A tag outside `IN_WORD_TAGS`
 * separates: `requireBoth` asks for both sides to separate instead of one.
 *
 * @param {ChildNode} node
 * @param {boolean} requireBoth
 */
function spaceAdjacentParts(node, requireBoth) {
  const next = node.nextSibling;
  const parent = node.parentNode;
  if (!next || !parent || !(node.textContent ?? '').trim() || !(next.textContent ?? '').trim()) return;
  if (/\s$/.test(node.textContent ?? '') || /^\s/.test(next.textContent ?? '')) return;
  if (CLOSING_PUNCTUATION.test(next.textContent ?? '')) return;
  /** @param {ChildNode} part */
  const separates = (part) =>
    part.nodeType === 1 && !IN_WORD_TAGS.has(/** @type {Element} */ (part).localName);
  const separate = requireBoth ? separates(node) && separates(next) : separates(node) || separates(next);
  if (separate) parent.insertBefore(/** @type {Document} */ (node.ownerDocument).createTextNode(' '), next);
}

/**
 * Rewrite definition lists into a bold term followed by its description.
 *
 * @param {Element} root
 */
function normalizeDefinitionLists(root) {
  const document = root.ownerDocument;
  for (const list of matchingElements(root, 'dl').reverse()) {
    for (const term of [...list.querySelectorAll('dt')]) {
      if (term.closest('dl') !== list) continue;
      const paragraph = document.createElement('p');
      const strong = document.createElement('strong');
      strong.innerHTML = term.innerHTML;
      spaceTermParts(strong);
      inlineBlocks(strong);
      // A term that already bolds its text would otherwise give `****Term****`.
      for (const inner of [...strong.querySelectorAll('strong, b')]) inner.replaceWith(...inner.childNodes);
      // Lists and other blocks cannot live inside one bold run; they follow the term.
      const blocks = [...strong.querySelectorAll(TERM_BLOCKS)].filter((block) =>
        !block.parentElement?.closest(TERM_BLOCKS));
      for (const block of blocks) block.remove();
      paragraph.appendChild(strong);
      if ((strong.textContent ?? '').trim() || strong.querySelector('img')) {
        term.replaceWith(paragraph, ...blocks);
      } else {
        term.replaceWith(...blocks);
      }
    }
    for (const description of [...list.querySelectorAll('dd')]) {
      if (description.closest('dl') !== list) continue;
      // CSS block children such as <strong>0</strong><span>Explanation</span>
      // otherwise collapse into "**0**Explanation" in Turndown.
      for (const child of [...description.childNodes]) {
        if (child.nodeType === 1 && child.nextSibling?.nodeType === 1) {
          description.insertBefore(document.createTextNode(' '), child.nextSibling);
        }
      }
      replaceTag(description, 'div');
    }
    if (list !== root) replaceTag(list, 'div');
  }
}

/**
 * @param {Element} el
 * @param {string} tag
 */
function replaceTag(el, tag) {
  const replacement = el.ownerDocument.createElement(tag);
  for (const attribute of [...el.attributes]) {
    replacement.setAttribute(attribute.name, attribute.value);
  }
  while (el.firstChild) replacement.appendChild(el.firstChild);
  el.replaceWith(replacement);
}

/**
 * A table converts to a GFM pipe table when every cell is a single span and
 * holds inline content only.
 *
 * @param {Element} table
 * @returns {boolean}
 */
export function isSimpleTable(table) {
  const rows = tableRows(table);
  if (rows.length === 0) return false;
  for (const row of rows) {
    for (const cell of tableCells(row)) {
      if (Number(cell.getAttribute('colspan') ?? 1) > 1) return false;
      if (Number(cell.getAttribute('rowspan') ?? 1) > 1) return false;
      if (cell.querySelector(TABLE_BLOCK_CONTENT)) return false;
    }
  }
  return true;
}

/** @param {Element} table @returns {Element[]} */
function tableRows(table) {
  return [...table.querySelectorAll('tr')].filter((row) => row.closest('table') === table);
}

/** @param {Element} row @returns {Element[]} */
function tableCells(row) {
  return [...row.children].filter((cell) => cell.localName === 'td' || cell.localName === 'th');
}

/**
 * Remove presentational attributes and unwrap attribute-less wrappers so a
 * raw HTML block stays small and stable across styling changes.
 *
 * @param {Element} root
 */
function minimizeRawHtml(root) {
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      if (!RAW_HTML_ATTRIBUTES.has(attribute.name.toLowerCase())) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  for (const columns of [...root.querySelectorAll('colgroup, col')]) columns.remove();
  for (const wrapper of [...root.querySelectorAll('div, span')].reverse()) {
    if (wrapper.attributes.length > 0) continue;
    // Two wrappers that CSS laid out as blocks would otherwise glue their words together.
    if (wrapper.previousSibling) spaceAdjacentParts(wrapper.previousSibling, true);
    spaceAdjacentParts(wrapper, true);
    wrapper.replaceWith(...wrapper.childNodes);
  }
}

/** @param {Element} root @returns {string} */
function minimizedHtml(root) {
  minimizeRawHtml(root);
  return (root.localName === 'div' || root.localName === 'span') && root.attributes.length === 0
    ? root.innerHTML
    : root.outerHTML;
}

/** @param {Element} root @returns {number} */
export function sanitizeRoot(root) {
  let removed = 0;
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (
        name.startsWith('on') ||
        name === 'style' ||
        name === 'srcdoc' ||
        name === 'srcset' ||
        name === 'ping' ||
        (ACTIVE_URL_ATTRIBUTES.includes(name) && unsafeProtocol(attribute.value))
      ) {
        element.removeAttribute(attribute.name);
        removed++;
      }
    }
  }
  return removed;
}

/** @param {string} value @returns {boolean} */
function unsafeProtocol(value) {
  const compact = value.trim().replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
  const match = compact.match(/^([a-z][a-z0-9+.-]*):/);
  return Boolean(match && !['http', 'https', 'mailto', 'tel'].includes(match[1]));
}

/**
 * @param {Element} root
 * @param {string} selector
 * @param {(element: Element) => boolean} predicate
 */
function markTopLevelRawHtml(root, selector, predicate) {
  const matches = matchingElements(root, selector).filter(predicate);
  for (const element of matches) {
    if (matches.some((other) => other !== element && other.contains(element))) continue;
    element.setAttribute(KEEP_ATTRIBUTE, '');
  }
}

/**
 * @param {import('turndown')} td
 * @returns {import('turndown')}
 */
export function addKeepRule(td) {
  td.addRule('astroAeoTabLabel', {
    filter: (node) => node.nodeName === 'STRONG' && node.getAttribute(TAB_LABEL_ATTRIBUTE) !== null,
    replacement: (_content, node) => {
      // Turndown escapes Markdown punctuation, but not HTML delimiters in text.
      const label = td.escape(node.textContent ?? '').replace(/&/g, '&amp;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `**${label}**`;
    },
  });
  // Added first so kept raw HTML and tables still take precedence.
  td.addRule('astroAeoImageGap', {
    filter: (node) => node.nodeName === 'IMG' && node.getAttribute(GAP_ATTRIBUTE) !== null &&
      node.getAttribute(KEEP_ATTRIBUTE) === null,
    replacement: (content, node, options) => {
      const markdown = /** @type {any} */ (options).rules.image.replacement(content, node, options);
      return markdown ? `${markdown} ` : '';
    },
  });
  td.addRule('astroAeoKeep', {
    filter: (node) => Boolean(node.getAttribute && node.getAttribute(KEEP_ATTRIBUTE) !== null),
    replacement: (_content, node) => {
      const el = /** @type {any} */ (node);
      el.removeAttribute(KEEP_ATTRIBUTE);
      for (const nested of el.querySelectorAll?.(`[${KEEP_ATTRIBUTE}]`) ?? []) {
        nested.removeAttribute(KEEP_ATTRIBUTE);
      }
      return `\n\n${minimizedHtml(el)}\n\n`;
    },
  });
  td.addRule('astroAeoTable', {
    filter: (node) => node.nodeName === 'TABLE' && node.getAttribute(KEEP_ATTRIBUTE) === null,
    replacement: (_content, node) => `\n\n${pipeTable(td, /** @type {any} */ (node))}\n\n`,
  });
  return td;
}

/**
 * @param {import('turndown')} td
 * @param {Element} table
 * @returns {string}
 */
function pipeTable(td, table) {
  const cell = (/** @type {Element} */ el) =>
    td
      .turndown(el.innerHTML)
      .replace(/\s*\n+\s*/g, ' ')
      .replace(/\|/g, '\\|')
      .trim();
  const rows = tableRows(table).map((row) => tableCells(row).map(cell));
  const width = Math.max(...rows.map((row) => row.length));
  if (width === 0) return '';
  const line = (/** @type {string[]} */ row) =>
    `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
  const [header, ...body] = rows;
  const caption = table.querySelector('caption');
  const captionText = caption && caption.closest('table') === table ? cell(caption) : '';
  return [
    ...(captionText ? [`_${captionText}_`, ''] : []),
    line(header),
    line(Array.from({ length: width }, () => '---')),
    ...body.map(line),
  ].join('\n');
}

/**
 * @param {Element} root
 * @param {string} baseUrl
 * @returns {number} attributes rewritten
 */
export function resolveUrls(root, baseUrl) {
  let rewritten = 0;
  for (const [selector, attribute] of URL_ATTRIBUTES) {
    for (const el of matchingElements(root, selector)) {
      const value = el.getAttribute(attribute);
      if (!value || value.startsWith('#')) continue;
      try {
        const resolved = new URL(value, baseUrl);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
        if (resolved.href === value) continue;
        el.setAttribute(attribute, resolved.href);
        rewritten++;
      } catch {}
    }
  }
  return rewritten;
}

/**
 * @param {Element} root
 * @returns {number} elements enriched
 */
export function enrichAccessibleNames(root) {
  let enriched = 0;

  for (const image of matchingElements(root, 'img')) {
    if ((image.getAttribute('alt') ?? '').trim()) continue;
    const name = accessibleName(image);
    if (!name) continue;
    image.setAttribute('alt', name);
    enriched++;
  }

  for (const link of matchingElements(root, 'a[href]')) {
    if ((link.textContent ?? '').trim()) continue;
    if ([...link.querySelectorAll('img')].some((image) => (image.getAttribute('alt') ?? '').trim())) {
      continue;
    }
    const name = accessibleName(link);
    if (!name) continue;
    link.textContent = name;
    enriched++;
  }

  return enriched;
}

/** @param {Element} element @returns {string} */
function accessibleName(element) {
  if (element.localName === 'img') {
    const alt = (element.getAttribute('alt') ?? '').trim();
    if (alt) return alt;
  }
  const ariaLabel = (element.getAttribute('aria-label') ?? '').trim();
  if (ariaLabel) return ariaLabel;

  const labelledBy = (element.getAttribute('aria-labelledby') ?? '').trim();
  if (labelledBy) {
    const document = element.ownerDocument;
    const label = labelledBy
      .split(/\s+/)
      .map((id) => document?.getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
    if (label) return label;
  }

  return (element.getAttribute('title') ?? '').trim();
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
