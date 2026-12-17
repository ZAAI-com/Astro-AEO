// @ts-check
import { closesFence, isListItem, openingFence } from '../corpus-blocks.js';
import { htmlTableShape, isHtmlTableBlock } from './html-table.js';

/** The line that opens every piece after the first, in English on every locale. */
export const CONTINUED_MARKER = '(continued)';

const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const LIST_ITEM = /^( {0,3})([-+*]|\d{1,9}[.)])(?:[ \t]+|$)/;

/**
 * @typedef {{ text: string; headings: string[]; kind: 'heading' | 'paragraph' | 'fence'; leading: number }} SplitUnit
 * @typedef {{ items: string[]; repeated: string | null; render: (items: string[]) => string }} BlockShape
 * @typedef {{ pieces: string[] } | { pieces: null; reason: 'indivisible' | 'header' | 'headings' }} SplitResult
 */

/**
 * Split a Markdown unit that alone exceeds the RAG token budget into pieces
 * that each start a record. Only a table (between rows, the header and
 * delimiter rows repeated), an HTML table (between body rows, everything
 * before and after them repeated, see `html-table.js`), a list (between
 * top-level items, nested and continuation lines kept with their item,
 * numbers kept) or a code fence (between lines, each piece wrapped in the
 * original opening fence and a closing fence) is split; prose and headings
 * never are. Every piece after the first starts with `(continued)` and a
 * blank line. The headings in front of the block go with the first piece,
 * headings trailing it with the last.
 * Pieces are filled greedily, each candidate measured on its complete text, so
 * a custom counter need not be additive. A piece over the budget is therefore
 * a single row, item or code line. A table or fence whose repeated part alone
 * (marker included) costs more than half the budget stays whole (`header`), as
 * does a unit with fewer than two rows, items or lines (`indivisible`) and a
 * unit whose first or last piece would exceed the budget only through the
 * headings it carries (`headings`), since no cut can make that piece fit.
 * The caller passes only a unit whose own text exceeds `maxTokens`.
 * @param {SplitUnit} unit
 * @param {{ maxTokens: number; count: (text: string) => Promise<number> }} input
 * @returns {Promise<SplitResult>}
 */
export async function splitOversizedUnit(unit, input) {
  const { lead, block, trail } = unitParts(unit);
  const shape = blockShape(unit.kind, block);
  if (!shape || shape.items.length < 2) return { pieces: null, reason: 'indivisible' };
  if (shape.repeated !== null && (await input.count(`${CONTINUED_MARKER}\n\n${shape.repeated}`)) > input.maxTokens / 2) return { pieces: null, reason: 'header' };
  /** @param {string[]} items @param {boolean} first @param {boolean} last @param {boolean} [headings] */
  const render = (items, first, last, headings = true) => [first ? (headings ? lead : '') : CONTINUED_MARKER, shape.render(items), last && headings ? trail : ''].filter(Boolean).join('\n\n');
  /** @type {string[][]} */
  const groups = [];
  let current = [shape.items[0]];
  for (let index = 1; index < shape.items.length; index++) {
    const candidate = [...current, shape.items[index]];
    if ((await input.count(render(candidate, groups.length === 0, index === shape.items.length - 1))) <= input.maxTokens) {
      current = candidate;
      continue;
    }
    groups.push(current);
    current = [shape.items[index]];
  }
  groups.push(current);
  if (groups.length < 2) return { pieces: null, reason: 'indivisible' };
  const pieces = groups.map((items, index) => render(items, index === 0, index === groups.length - 1));
  // Every piece of two or more rows, items or lines was measured within the
  // budget above; a piece of one was not. The first piece carries the leading
  // headings and the last the trailing ones: when they alone push a piece of
  // one over the budget, no cut can make it fit, so the unit stays whole
  // rather than be flagged as a single row, item or line over the budget.
  /** @param {number} index */
  const overByHeadings = async (index) => {
    const first = index === 0;
    const last = index === groups.length - 1;
    if (groups[index].length > 1 || !(first ? lead : trail) || (await input.count(pieces[index])) <= input.maxTokens) return false;
    return (await input.count(render(groups[index], first, last, false))) <= input.maxTokens;
  };
  if ((await overByHeadings(0)) || (await overByHeadings(groups.length - 1))) return { pieces: null, reason: 'headings' };
  return { pieces };
}

/** The unit's text is its leading headings, its block and its trailing
 * headings, joined by blank lines.
 * @param {SplitUnit} unit */
function unitParts(unit) {
  const lead = unit.headings.slice(0, unit.leading).join('\n\n');
  const trail = unit.headings.slice(unit.leading).join('\n\n');
  const block = unit.text.slice(lead ? lead.length + 2 : 0, trail ? unit.text.length - trail.length - 2 : unit.text.length);
  return { lead, block, trail };
}

/** @param {SplitUnit['kind']} kind @param {string} block @returns {BlockShape | null} */
function blockShape(kind, block) {
  const lines = block.split('\n');
  if (kind === 'fence') {
    const fence = openingFence(lines[0]);
    if (!fence) return null;
    const closed = lines.length > 1 && closesFence(/** @type {string} */ (lines.at(-1)), fence);
    const open = lines[0];
    const close = closed ? /** @type {string} */ (lines.at(-1)) : `${/^ */.exec(open)?.[0] ?? ''}${fence.marker.repeat(fence.length)}`;
    return { items: lines.slice(1, closed ? -1 : undefined), repeated: `${open}\n${close}`, render: (items) => [open, ...items, close].join('\n') };
  }
  if (kind !== 'paragraph') return null;
  if (isHtmlTableBlock(block)) {
    const table = htmlTableShape(block);
    if (!table) return null;
    const { prefix, separator, suffix } = table;
    return { items: table.items, repeated: `${prefix}${suffix}`, render: (items) => `${prefix}${items.join(separator)}${suffix}` };
  }
  if (lines.length > 2 && lines[0].includes('|') && lines[1].includes('|') && TABLE_DELIMITER.test(lines[1])) {
    const header = `${lines[0]}\n${lines[1]}`;
    return { items: lines.slice(2), repeated: header, render: (items) => [header, ...items].join('\n') };
  }
  if (isListItem(lines[0])) {
    /** @type {string[]} */
    const items = [];
    let contentOffset = 0;
    for (const line of lines) {
      const marker = LIST_ITEM.exec(line);
      // A marker indented less than the current item's content starts a
      // sibling; anything else (nested items, continuation) stays with it.
      if (marker && (!items.length || marker[1].length < contentOffset)) {
        items.push(line);
        contentOffset = marker[1].length + marker[2].length + 1;
      } else items[items.length - 1] += `\n${line}`;
    }
    return { items, repeated: null, render: (items) => items.join('\n') };
  }
  return null;
}
