// @ts-check
// Extraction pass: drop decorative heading permalinks without removing linked title text.
import { KEEP_ATTRIBUTE, matchingElements } from './dom.js';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const HIDDEN_LABEL = '[aria-hidden="true"], svg, .sr-only, .visually-hidden, .screen-reader-text';
const WORD = /[\p{L}\p{N}]/u;

/**
 * Remove permalinks that point at the heading they sit in or beside. A link inside the heading
 * is removed only if it has no visible letters or numbers, ignoring hidden icons and
 * screen-reader labels. A link that is the heading's next or previous element sibling is
 * removed when only whitespace or comments separate them (Starlight's `.sl-anchor-link`,
 * `rehype-autolink-headings` with `before` or `after`). Other fragment links stay as authored.
 *
 * @param {Element} root
 * @returns {number} links removed
 */
export function removeHeadingSelfLinks(root) {
  /** @type {Set<Element>} */
  const links = new Set();
  for (const heading of matchingElements(root, HEADINGS)) {
    const id = heading.getAttribute('id');
    if (!id || heading.closest(`[${KEEP_ATTRIBUTE}]`)) continue;
    for (const link of heading.querySelectorAll('a[href]')) {
      if (pointsAt(link, id) && !hasWords(link)) links.add(link);
    }
    for (const sibling of [adjacent(heading, 'nextSibling'), adjacent(heading, 'previousSibling')]) {
      // A heading that is the root itself has its siblings outside the content.
      if (sibling?.localName === 'a' && pointsAt(sibling, id) && !sibling.hasAttribute(KEEP_ATTRIBUTE) && root.contains(sibling)) links.add(sibling);
    }
  }
  for (const link of links) link.remove();
  return links.size;
}

/** @param {Element} link @param {string} id */
function pointsAt(link, id) {
  const href = link.getAttribute('href') ?? '';
  if (!href.startsWith('#')) return false;
  const fragment = href.slice(1);
  if (fragment === id) return true;
  try {
    return decodeURIComponent(fragment) === id;
  } catch {
    return false;
  }
}

/** @param {Element} link */
function hasWords(link) {
  const clone = /** @type {Element} */ (link.cloneNode(true));
  for (const hidden of clone.querySelectorAll(HIDDEN_LABEL)) hidden.remove();
  return WORD.test(clone.textContent ?? '');
}

/**
 * The nearest element before or after a heading, past whitespace and comments.
 * @param {Element} heading @param {'nextSibling' | 'previousSibling'} direction
 * @returns {Element | null}
 */
function adjacent(heading, direction) {
  let node = heading[direction];
  while (node && (node.nodeType === 8 || (node.nodeType === 3 && !(node.textContent ?? '').trim()))) node = node[direction];
  return node?.nodeType === 1 ? /** @type {Element} */ (node) : null;
}
