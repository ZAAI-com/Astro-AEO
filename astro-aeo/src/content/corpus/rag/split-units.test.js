import { describe, expect, test } from 'vitest';
import { CONTINUED_MARKER, splitOversizedUnit } from './split-units.js';
import { planMarkdownUnits } from '../markdown-units.js';
import { countApproximateTokens } from '../corpus-tokenizer.js';

const approx = async (/** @type {string} */ text) => countApproximateTokens(text);
const only = (/** @type {string} */ markdown) => {
  const units = planMarkdownUnits(markdown);
  expect(units).toHaveLength(1);
  return units[0];
};
const split = async (/** @type {string} */ markdown, maxTokens = 512, count = approx) => splitOversizedUnit(only(markdown), { maxTokens, count });
const continued = `${CONTINUED_MARKER}\n\n`;
const header = '| Plan | Seats | Price | Includes |\n| ---- | ----- | ----- | -------- |';
const rows = Array.from({ length: 40 }, (_, index) => `| Plan ${index + 1} | ${(index + 1) * 5} | ${(index + 1) * 9} | Email support and onboarding call |`);
const table = `${header}\n${rows.join('\n')}`;

describe('splitOversizedUnit', () => {
  test('splits a 40-row table at 512 tokens between rows, repeating the header after the marker', async () => {
    expect(countApproximateTokens(table)).toBeGreaterThan(512);
    const { pieces } = await split(table);
    expect(pieces).toEqual([`${header}\n${rows.slice(0, 26).join('\n')}`, `${continued}${header}\n${rows.slice(26).join('\n')}`]);
    for (const piece of pieces ?? []) expect(countApproximateTokens(piece)).toBeLessThanOrEqual(512);
    // Greedy: the first piece could not take the next row.
    expect(countApproximateTokens(`${header}\n${rows.slice(0, 27).join('\n')}`)).toBeGreaterThan(512);
  });

  test('puts leading headings on the first piece and trailing headings on the last', async () => {
    const { pieces } = await split(`## Pricing\n\n${table}\n\n## Notes`);
    expect(pieces?.[0].startsWith(`## Pricing\n\n${header}\n| Plan 1 |`)).toBe(true);
    expect(pieces?.slice(1).every((piece) => piece.startsWith(`${continued}${header}\n`))).toBe(true);
    expect(pieces?.at(-1)?.endsWith(`${rows[39]}\n\n## Notes`)).toBe(true);
    expect(pieces?.slice(0, -1).some((piece) => piece.includes('## Notes'))).toBe(false);
  });

  test('splits a bullet list between items', async () => {
    const items = Array.from({ length: 30 }, (_, index) => `- Item ${index + 1} explains one feature of the product in a short sentence.`);
    const { pieces } = await split(items.join('\n'), 60);
    expect(pieces?.length).toBeGreaterThan(2);
    expect(pieces?.[0].startsWith('- Item 1 ')).toBe(true);
    expect(pieces?.slice(1).every((piece) => piece.startsWith(`${continued}- Item `))).toBe(true);
    expect(pieces?.map((piece, index) => (index ? piece.slice(continued.length) : piece)).join('\n')).toBe(items.join('\n'));
    for (const piece of pieces ?? []) expect(countApproximateTokens(piece)).toBeLessThanOrEqual(60);
  });

  test('keeps the original numbers of an ordered list', async () => {
    const items = Array.from({ length: 30 }, (_, index) => `${index + 1}. Step ${index + 1} runs one command and checks its output.`);
    const { pieces } = await split(items.join('\n'), 60);
    expect(pieces?.length).toBeGreaterThan(1);
    const second = String(pieces?.[1]).slice(continued.length);
    const number = Number(/^(\d+)\. /.exec(second)?.[1]);
    expect(number).toBeGreaterThan(1);
    expect(second.startsWith(`${number}. Step ${number} `)).toBe(true);
  });

  test('keeps nested items and continuation lines with their top-level item', async () => {
    const items = Array.from({ length: 12 }, (_, index) => [`1. Parent ${index + 1} has two children.`, `   - Child ${index + 1}a of the parent item.`, `   - Child ${index + 1}b of the parent item.`, `   continues the parent ${index + 1} text.`].join('\n'));
    const { pieces } = await split(items.join('\n'), 70);
    expect(pieces?.length).toBeGreaterThan(1);
    for (const [index, piece] of (pieces ?? []).entries()) {
      const body = index ? piece.slice(continued.length) : piece;
      expect(body.startsWith('1. Parent ')).toBe(true);
      expect(body.endsWith('text.')).toBe(true);
      for (const [, parent] of body.matchAll(/^1\. Parent (\d+) /gm)) expect(body).toContain(`   - Child ${parent}b of the parent item.\n   continues the parent ${parent} text.`);
    }
  });

  test('splits a fence between lines, keeping the opening line and closing every piece', async () => {
    const open = '```ts title="config.ts"';
    const lines = Array.from({ length: 60 }, (_, index) => `const value${index} = computeSomething(${index}, 'argument');`);
    const { pieces } = await split(`${open}\n${lines.join('\n')}\n\`\`\``, 120);
    expect(pieces?.length).toBeGreaterThan(2);
    for (const [index, piece] of (pieces ?? []).entries()) {
      expect(piece.startsWith(index ? `${continued}${open}\n` : `${open}\n`)).toBe(true);
      expect(piece.endsWith('\n```')).toBe(true);
      expect(countApproximateTokens(piece)).toBeLessThanOrEqual(120);
    }
    const body = (pieces ?? []).flatMap((piece) => piece.split('\n').filter((line) => line.startsWith('const ')));
    expect(body).toEqual(lines);
    // An unclosed fence gets a matching closing fence on every piece.
    const unclosed = await split(`~~~~py\n${lines.join('\n')}`, 120);
    expect(unclosed.pieces?.every((piece) => piece.endsWith('\n~~~~'))).toBe(true);
  });

  test('never splits prose, a heading, or a block with a single row, item or line', async () => {
    const prose = 'A long paragraph. '.repeat(200).trim();
    for (const markdown of [prose, `${header}\n${rows[0]}`, `- ${prose}`, `\`\`\`\n${prose}\n\`\`\``]) expect(await split(markdown, 20)).toEqual({ pieces: null, reason: 'indivisible' });
    expect(await splitOversizedUnit({ text: '# Title', headings: ['# Title'], kind: 'heading', leading: 1 }, { maxTokens: 1, count: approx })).toEqual({ pieces: null, reason: 'indivisible' });
  });

  test('keeps a table or fence whole when the repeated part costs more than half the budget', async () => {
    const wide = `| ${Array.from({ length: 30 }, (_, index) => `Column ${index}`).join(' | ')} |\n|${' --- |'.repeat(30)}`;
    const wideRows = Array.from({ length: 20 }, () => `|${' x |'.repeat(30)}`);
    expect(await split(`${wide}\n${wideRows.join('\n')}`, 200)).toEqual({ pieces: null, reason: 'header' });
    const fence = `\`\`\`ts ${'meta '.repeat(80)}\n${'line();\n'.repeat(80)}\`\`\``;
    expect(await split(fence, 150)).toEqual({ pieces: null, reason: 'header' });
    // The same fence splits once the budget leaves room for its lines.
    expect((await split(fence, 260)).pieces?.length).toBeGreaterThan(1);
  });

  test('keeps a unit whole when its headings alone push the first or last piece over the budget', async () => {
    const heading = `## ${'Pricing details for every plan we sell '.repeat(12).trim()}`;
    // One row fits with the header and the marker, but not beside the heading as well.
    expect(countApproximateTokens(`${continued}${header}\n${rows[0]}`)).toBeLessThanOrEqual(160);
    expect(countApproximateTokens(`${heading}\n\n${header}\n${rows[0]}`)).toBeGreaterThan(160);
    expect(await split(`${heading}\n\n${table}`, 160)).toEqual({ pieces: null, reason: 'headings' });
    expect(await split(`${table}\n\n${heading}`, 160)).toEqual({ pieces: null, reason: 'headings' });
    // A shorter heading leaves room for a row: the table splits and every piece fits.
    const shorter = `## ${'Pricing details for every plan we sell '.repeat(10).trim()}`;
    const { pieces } = await split(`${shorter}\n\n${table}`, 160);
    expect(pieces?.[0].startsWith(`${shorter}\n\n${header}\n${rows[0]}`)).toBe(true);
    for (const piece of pieces ?? []) expect(countApproximateTokens(piece)).toBeLessThanOrEqual(160);
    // A first row over the budget on its own still splits, and only its piece is over.
    const long = `| Plan X | 1 | 1 | ${'Every feature listed in full. '.repeat(60)}|`;
    const first = await split(`## Pricing\n\n${header}\n${long}\n${rows.join('\n')}`);
    expect((first.pieces ?? []).filter((piece) => countApproximateTokens(piece) > 512)).toEqual([`## Pricing\n\n${header}\n${long}`]);
  });

  test('leaves only a piece holding one row over the budget oversized', async () => {
    const long = `| Plan X | 1 | 1 | ${'Every feature listed in full. '.repeat(60)}|`;
    const mixed = [...rows.slice(0, 20), long, ...rows.slice(20)];
    const { pieces } = await split(`${header}\n${mixed.join('\n')}`);
    const over = (pieces ?? []).filter((piece) => countApproximateTokens(piece) > 512);
    expect(over).toEqual([`${continued}${header}\n${long}`]);
  });

  test('splits a one-line HTML table between body rows, repeating everything around them', async () => {
    const prefix = '<table><thead><tr><th scope="col">Integration</th><th scope="col">Capabilities</th><th scope="col">Connection</th><th scope="col">Boundary</th></tr></thead><tbody>';
    const suffix = '</tbody></table>';
    const htmlRows = Array.from(
      { length: 8 },
      (_, index) => `<tr><th scope="row">Device ${index + 1} Pilot telemetry and controls for one device family.</th><td><ul><li>Energy telemetry</li><li>State of charge</li><li>Controls</li></ul></td><td>Cloud API</td><td>Available controls depend on the live capability response.</td></tr>`,
    );
    const html = `${prefix}${htmlRows.join('')}${suffix}`;
    expect(countApproximateTokens(html)).toBeGreaterThan(512);
    const { pieces } = await split(`## Integrations\n\n${html}`);
    expect(pieces?.length).toBeGreaterThan(1);
    expect(pieces?.[0].startsWith(`## Integrations\n\n${prefix}${htmlRows[0]}`)).toBe(true);
    /** @type {string[]} */
    const seen = [];
    for (const [index, piece] of (pieces ?? []).entries()) {
      expect(countApproximateTokens(piece)).toBeLessThanOrEqual(512);
      const table = index ? piece.slice(continued.length) : piece.slice('## Integrations\n\n'.length);
      if (index) expect(piece.startsWith(`${continued}${prefix}`)).toBe(true);
      expect(table.startsWith(prefix) && table.endsWith(suffix)).toBe(true);
      seen.push(table.slice(prefix.length, -suffix.length));
    }
    expect(seen.join('')).toBe(htmlRows.join(''));
    // Greedy: the first piece could not take the next row.
    const firstRows = seen[0].split('</tr>').length - 1;
    expect(countApproximateTokens(`## Integrations\n\n${prefix}${htmlRows.slice(0, firstRows + 1).join('')}${suffix}`)).toBeGreaterThan(512);
  });

  test('splits an HTML table with a colspan header and keeps rows a rowspan binds together', async () => {
    const prefix = '<table aria-label="Top generation days."><thead><tr><th scope="col">Rank</th><th scope="col">Day</th><th scope="col" colspan="2">Solar energy</th></tr></thead><tbody>';
    const suffix = '</tbody></table>';
    const day = (/** @type {number} */ index) => `<tr><td>${String(index + 1).padStart(2, '0')}</td><th scope="row">${index + 1} Jun</th><td></td><td>${180 - index},${String(index * 37).padStart(3, '0')} kWh</td></tr>`;
    const bound = '<tr><td rowspan="2">Tie</td><th scope="row">1 Jul</th><td></td><td>99 kWh</td></tr><tr><th scope="row">2 Jul</th><td></td><td>99 kWh</td></tr>';
    const items = [...Array.from({ length: 12 }, (_, index) => day(index)), bound, ...Array.from({ length: 12 }, (_, index) => day(index + 12))];
    const { pieces } = await split(`${prefix}${items.join('')}${suffix}`, 260);
    expect(pieces?.length).toBeGreaterThan(2);
    for (const piece of pieces ?? []) expect(countApproximateTokens(piece)).toBeLessThanOrEqual(260);
    expect(pieces?.filter((piece) => piece.includes('1 Jul'))).toEqual(pieces?.filter((piece) => piece.includes(bound)));
  });

  test('keeps an HTML table whole when it cannot be cut or its header costs more than half the budget', async () => {
    const htmlRows = Array.from({ length: 20 }, (_, index) => `<tr><td>Row ${index + 1} with a few words of text.</td></tr>`);
    const footed = `<table><tbody>${htmlRows.join('')}</tbody><tfoot><tr><td>Total</td></tr></tfoot></table>`;
    expect(await split(footed, 60)).toEqual({ pieces: null, reason: 'indivisible' });
    const wide = `<table><thead><tr>${Array.from({ length: 12 }, (_, index) => `<th scope="col">Column ${index}</th>`).join('')}</tr></thead><tbody>`;
    expect(await split(`${wide}${htmlRows.join('')}</tbody></table>`, 200)).toEqual({ pieces: null, reason: 'header' });
    expect((await split(`${wide}${htmlRows.join('')}</tbody></table>`, 500)).pieces?.length).toBeGreaterThan(1);
  });

  test('measures complete candidates with a custom non-additive counter', async () => {
    /** @type {string[]} */
    const seen = [];
    // Distinct words: adding a row of known words costs nothing.
    const distinct = async (/** @type {string} */ text) => {
      seen.push(text);
      return new Set(text.split(/\s+/)).size;
    };
    const items = Array.from({ length: 24 }, (_, index) => `- topic${index % 16} shared words here`);
    expect(await distinct(items.join('\n'))).toBeGreaterThan(14);
    seen.length = 0;
    const { pieces } = await split(items.join('\n'), 14, distinct);
    // Only what the splitter measured, before the checks below measure anything.
    const measured = [...seen];
    expect(pieces?.length).toBeGreaterThan(1);
    for (const piece of pieces ?? []) {
      // A piece of two or more items is a candidate the splitter measured whole.
      if (piece.split('\n').filter((line) => line.startsWith('- ')).length > 1) expect(measured).toContain(piece);
      expect(await distinct(piece)).toBeLessThanOrEqual(14);
    }
    expect(pieces?.slice(1).every((piece) => piece.startsWith(continued))).toBe(true);
  });
});
