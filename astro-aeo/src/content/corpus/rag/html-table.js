// @ts-check

/**
 * One start or end tag. Quoted attribute values are consumed whole, so a `<tr>` written inside
 * an attribute is never read as a row.
 */
const TAG = /<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
/** Markup whose text is not markup, or that this cut cannot repeat or keep whole. */
const UNSUPPORTED = /<(?:!--|\/?(?:script|style|template|textarea|tfoot)\b)/i;
const ROWSPAN = /(?:^|\s)rowspan\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const TABLE_START = /^ {0,3}<table[\s>]/i;
const TABLE_END = /^\s*(?:<\/tbody\s*>\s*)?<\/table\s*>\s*$/i;

/**
 * @typedef {{ start: number; end: number; section: 'thead' | 'tbody' | 'table'; cells: string[]; headerOnly: boolean }} TableRow
 * @typedef {{ prefix: string; items: string[]; separator: string; suffix: string }} HtmlTableShape
 */

/** @param {string} block */
export function isHtmlTableBlock(block) {
  return TABLE_START.test(block);
}

/**
 * The rows of a block that is exactly one HTML `<table>` element, cut verbatim from its text.
 * `prefix` is everything before the first body row (the opening tag, a caption, the header and
 * `<tbody>`), `suffix` everything after the last (`</tbody></table>`), and each item one body
 * row, or the rows a body cell's `rowspan` binds together (`rowspan="0"` binds the rest of the
 * body). Header rows are the rows of `<thead>`, or without one the leading rows of only `<th>`
 * cells. `separator` is the text between the first two items, empty for the one-line tables of
 * the companions. Anything the cut cannot repeat or keep whole returns `null`, so the table
 * stays whole: a nested table, `<tfoot>`, a second `<thead>` or `<tbody>`, a comment, script,
 * style, template or textarea, a row without its end tag, text between body rows or around the
 * table, a header `rowspan` reaching the body, or no body row.
 * @param {string} block
 * @returns {HtmlTableShape | null}
 */
export function htmlTableShape(block) {
  if (!TABLE_START.test(block) || UNSUPPORTED.test(block)) return null;
  const tags = [...block.matchAll(TAG)].map((match) => ({
    end: match[1] === '/',
    name: match[2].toLowerCase(),
    attributes: match[3],
    start: /** @type {number} */ (match.index),
    stop: /** @type {number} */ (match.index) + match[0].length,
  }));
  const named = (/** @type {string} */ name, /** @type {boolean} */ end) => tags.filter((tag) => tag.name === name && tag.end === end).length;
  if (tags[0]?.name !== 'table' || tags[0].end || block.slice(0, tags[0].start).trim() !== '') return null;
  if (named('table', false) !== 1 || named('table', true) !== 1 || named('thead', false) > 1 || named('tbody', false) > 1) return null;

  /** @type {TableRow[]} */
  const rows = [];
  /** @type {'thead' | 'tbody' | 'table'} */
  let section = 'table';
  /** @type {TableRow | null} */
  let row = null;
  for (const tag of tags) {
    if (tag.name === 'thead' || tag.name === 'tbody') {
      if (row) return null;
      section = tag.end ? 'table' : tag.name;
    } else if (tag.name === 'tr') {
      if (!tag.end) {
        if (row) return null;
        row = { start: tag.start, end: -1, section, cells: [], headerOnly: true };
      } else {
        if (!row) return null;
        row.end = tag.stop;
        rows.push(row);
        row = null;
      }
    } else if (row && !tag.end && (tag.name === 'td' || tag.name === 'th')) {
      row.cells.push(tag.attributes);
      if (tag.name === 'td') row.headerOnly = false;
    }
  }
  if (row) return null;

  const theadRows = rows.filter((candidate) => candidate.section === 'thead').length;
  let headerCount = theadRows;
  if (theadRows === 0) while (headerCount < rows.length && rows[headerCount].headerOnly && rows[headerCount].cells.length > 0) headerCount++;
  // The header rows come first; a <thead> after a body row is not a header this cut can repeat.
  if (rows.slice(0, headerCount).some((candidate) => candidate.section !== rows[0].section)) return null;
  const header = rows.slice(0, headerCount);
  const body = rows.slice(headerCount);
  if (body.length === 0 || body.some((candidate) => candidate.section === 'thead' || candidate.section !== body[0].section)) return null;
  // Without <thead>, header and body share one row group, so a header rowspan may reach the body.
  if (theadRows === 0 && header.some((_, index) => reach(rows, index) >= headerCount)) return null;

  for (let index = 1; index < body.length; index++) {
    if (block.slice(body[index - 1].end, body[index].start).trim() !== '') return null;
  }
  const last = /** @type {TableRow} */ (body.at(-1));
  if (!TABLE_END.test(block.slice(last.end))) return null;

  /** @type {string[]} */
  const items = [];
  let index = 0;
  while (index < body.length) {
    const first = index;
    let bound = reach(body, index);
    index++;
    while (index <= bound && index < body.length) {
      bound = Math.max(bound, reach(body, index));
      index++;
    }
    items.push(block.slice(body[first].start, body[index - 1].end));
  }
  const separator = items.length > 1 ? block.slice(body[0].end, body[1].start) : '';
  return { prefix: block.slice(0, body[0].start), items, separator, suffix: block.slice(last.end) };
}

/**
 * The index of the last row that row `index` reaches through its cells' `rowspan`. A value that
 * is not a number counts as 1, `0` reaches the last row, and HTML's 65,534 cap applies.
 * @param {TableRow[]} rows @param {number} index
 */
function reach(rows, index) {
  let bound = index;
  for (const attributes of rows[index]?.cells ?? []) {
    const match = ROWSPAN.exec(attributes);
    if (!match) continue;
    const value = Number.parseInt((match[1] ?? match[2] ?? match[3] ?? '').trim(), 10);
    if (value === 0) bound = rows.length - 1;
    else if (value > 1) bound = Math.max(bound, index + Math.min(value, 65534) - 1);
  }
  return bound;
}
