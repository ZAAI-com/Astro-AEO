// @ts-check
// Extraction pass: heading permalinks removed, so their symbol or screen-reader label
// (Starlight's "Section titled …") does not follow every heading as a link.
import { KEEP_ATTRIBUTE, matchingElements } from './dom.js';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/**
 * Remove the links that point at the heading they sit in or beside. Such a link repeats the
 * heading for a reader who already has it: removed is an `<a href="#id">` inside the heading with
 * that `id` that is not the heading's whole text (a link that is the whole text stays a link), or
 * one that is the heading's next or previous element sibling with only whitespace or comments
 * between them (Starlight's `.sl-anchor-link`, `rehype-autolink-headings` with `before` or
 * `after`). A link to any other fragment, and anything in kept HTML, stays as authored.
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
    const whole = text(heading);
    for (const link of heading.querySelectorAll('a[href]')) {
      if (pointsAt(link, id) && text(link) !== whole) links.add(link);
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

/** @param {Element} element */
function text(element) {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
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
