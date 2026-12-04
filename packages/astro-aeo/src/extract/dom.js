// @ts-check
// Shared pieces of the extraction passes: the attribute names the passes mark elements
// with, and the small DOM helpers several passes use.

export const NEVER_CONTENT = [
  'script',
  'style',
  'noscript',
  'iframe',
  'head',
  'meta',
  'base',
  'link',
];

export const KEEP_ATTRIBUTE = 'data-astro-aeo-keep';
export const TAB_LABEL_ATTRIBUTE = 'data-astro-aeo-tab-label';

/**
 * Return matching descendants and the root itself when it matches. Native
 * `querySelectorAll()` deliberately excludes the root, which otherwise makes
 * selected links, images, and preserved roots behave differently from children.
 *
 * @param {Element} root
 * @param {string} selector
 * @returns {Element[]}
 */
export function matchingElements(root, selector) {
  return [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
}

/** Marks an image whose Markdown needs a trailing space before inline content. */
export const GAP_ATTRIBUTE = 'data-astro-aeo-gap';

/** Text that attaches to the word before it, so no separating space goes in front. */
export const CLOSING_PUNCTUATION = /^[.,:;!?)\]}]/;

/** Inline tags that often split one word, such as a drop cap in `<b>S</b>tatus`. */
const IN_WORD_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'code',
  'em',
  'i',
  'mark',
  's',
  'small',
  'strong',
  'sub',
  'sup',
  'u',
]);

/**
 * Insert one space between a node and its next sibling when their texts touch
 * and the tags say CSS lays them out apart. A tag outside `IN_WORD_TAGS`
 * separates: `requireBoth` asks for both sides to separate instead of one.
 *
 * @param {ChildNode} node
 * @param {boolean} requireBoth
 */
export function spaceAdjacentParts(node, requireBoth) {
  const next = node.nextSibling;
  const parent = node.parentNode;
  if (!next || !parent || !(node.textContent ?? '').trim() || !(next.textContent ?? '').trim())
    return;
  if (/\s$/.test(node.textContent ?? '') || /^\s/.test(next.textContent ?? '')) return;
  if (CLOSING_PUNCTUATION.test(next.textContent ?? '')) return;
  /** @param {ChildNode} part */
  const separates = (part) =>
    part.nodeType === 1 && !IN_WORD_TAGS.has(/** @type {Element} */ (part).localName);
  const separate = requireBoth
    ? separates(node) && separates(next)
    : separates(node) || separates(next);
  if (separate)
    parent.insertBefore(/** @type {Document} */ (node.ownerDocument).createTextNode(' '), next);
}

/**
 * @param {Element} el
 * @param {string} tag
 */
export function replaceTag(el, tag) {
  const replacement = el.ownerDocument.createElement(tag);
  for (const attribute of [...el.attributes]) {
    replacement.setAttribute(attribute.name, attribute.value);
  }
  while (el.firstChild) replacement.appendChild(el.firstChild);
  el.replaceWith(replacement);
}

/** @param {Element} element @returns {string} */
export function accessibleName(element) {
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
