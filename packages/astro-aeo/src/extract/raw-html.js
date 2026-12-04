// @ts-check
// Tables and raw HTML: simple-table detection, raw-HTML marking and minimization, and the
// Turndown rules for kept HTML, tab labels, image gaps and pipe tables.
import {
  GAP_ATTRIBUTE,
  KEEP_ATTRIBUTE,
  matchingElements,
  spaceAdjacentParts,
  TAB_LABEL_ATTRIBUTE,
} from './dom.js';

/**
 * Attributes a raw HTML block may keep. Everything else (classes, ids,
 * `data-*`, framework scoping attributes) is presentation and is dropped.
 */
const RAW_HTML_ATTRIBUTES = new Set([
  'href',
  'src',
  'alt',
  'title',
  'colspan',
  'rowspan',
  'scope',
  'headers',
  'datetime',
  'lang',
  'aria-label',
  'poster',
  'type',
]);

/** Cell content a GFM pipe table cannot represent on one line. */
const TABLE_BLOCK_CONTENT =
  'p, ul, ol, pre, blockquote, table, h1, h2, h3, h4, h5, h6, hr, dl, figure';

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
export function minimizedHtml(root) {
  minimizeRawHtml(root);
  return (root.localName === 'div' || root.localName === 'span') && root.attributes.length === 0
    ? root.innerHTML
    : root.outerHTML;
}

/**
 * @param {Element} root
 * @param {string} selector
 * @param {(element: Element) => boolean} predicate
 */
export function markTopLevelRawHtml(root, selector, predicate) {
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
      const label = td
        .escape(node.textContent ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `**${label}**`;
    },
  });
  // Added first so kept raw HTML and tables still take precedence.
  td.addRule('astroAeoImageGap', {
    filter: (node) =>
      node.nodeName === 'IMG' &&
      node.getAttribute(GAP_ATTRIBUTE) !== null &&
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
