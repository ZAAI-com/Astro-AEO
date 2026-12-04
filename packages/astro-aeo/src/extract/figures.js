// @ts-check
// Extraction passes: figures (alternate images, captions, inline spacing) and definition
// lists, rewritten into ordinary blocks.
import {
  accessibleName,
  CLOSING_PUNCTUATION,
  GAP_ATTRIBUTE,
  matchingElements,
  replaceTag,
  spaceAdjacentParts,
} from './dom.js';

/**
 * Container blocks flattened inside a caption or a definition term, so the
 * emphasis or bold run built around them stays on one line. Lists, code,
 * tables and rules keep their own Turndown rules and stay blocks.
 */
const INLINE_BLOCKS =
  'address, article, aside, blockquote, div, footer, h1, h2, h3, h4, h5, h6, header, hgroup, p, section';

/** A dark-mode display utility, with stacked variants and `!` modifiers. */
const DARK_SHOWN =
  /(?:^|\s)(?:[\w-]+:)*dark:(?:[\w-]+:)*!?(?:block|inline(?:-block|-flex|-grid|-table)?|flex|grid|contents|flow-root|list-item|table(?:-[a-z-]+)?)!?(?=\s|$)/;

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
      const image =
        child.localName === 'img'
          ? child
          : child.localName === 'picture'
            ? child.querySelector('img')
            : null;
      if (image) {
        if (
          accessibleName(image) &&
          (isImageLike(nextEl) ||
            (!BLOCK_NEIGHBOURS.has(nextEl.localName) && (nextEl.textContent ?? '').trim()))
        ) {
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
  'address',
  'article',
  'aside',
  'blockquote',
  'div',
  'dl',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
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
export function normalizeFigures(root) {
  const document = root.ownerDocument;
  for (const figure of matchingElements(root, 'figure').reverse()) {
    let images = [...figure.querySelectorAll('img')].filter(
      (image) => image.closest('figure') === figure,
    );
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
      const label = (
        figure.getAttribute('aria-label') ??
        figure.querySelector('[aria-label]')?.getAttribute('aria-label') ??
        ''
      ).trim();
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

/** Blocks moved out of a definition term instead of being bolded. */
const TERM_BLOCKS = 'ul, ol, pre, table, blockquote';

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
 * Rewrite definition lists into a bold term followed by its description.
 *
 * @param {Element} root
 */
export function normalizeDefinitionLists(root) {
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
      for (const inner of [...strong.querySelectorAll('strong, b')])
        inner.replaceWith(...inner.childNodes);
      // Lists and other blocks cannot live inside one bold run; they follow the term.
      const blocks = [...strong.querySelectorAll(TERM_BLOCKS)].filter(
        (block) => !block.parentElement?.closest(TERM_BLOCKS),
      );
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
