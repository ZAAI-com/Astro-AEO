// @ts-check
import { scanMarkdownBlocks } from './corpus-blocks.js';

/** Heading-aware indivisible units shared by corpus and record planners.
 * Consecutive headings travel with their first content block. A trailing
 * heading belongs to the prior unit rather than a heading-only new chunk.
 * `kind` is the kind of the unit's content block (`heading` for a unit of
 * headings only) and `leading` counts the headings in front of that block;
 * the rest of `headings` trail it. RAG planning uses both to split an
 * oversized table, list or fence (`rag/split-units.js`).
 * @param {string} markdown
 */
export function planMarkdownUnits(markdown) {
  const blocks = scanMarkdownBlocks(markdown);
  /** @type {Array<{ text: string; startLine: number; endLine: number; sectionStart: boolean; headings: string[]; kind: 'heading' | 'paragraph' | 'fence'; leading: number }>} */
  const units = [];
  /** @type {typeof blocks} */
  let headings = [];
  for (const block of blocks) {
    if (block.kind === 'heading') {
      headings.push(block);
      continue;
    }
    units.push({ text: [...headings, block].map((item) => item.text).join('\n\n'), startLine: headings[0]?.startLine ?? block.startLine, endLine: block.endLine, sectionStart: headings.length > 0, headings: headings.map((item) => item.text), kind: block.kind, leading: headings.length });
    headings = [];
  }
  if (headings.length) {
    const text = headings.map((item) => item.text).join('\n\n');
    const last = units.at(-1);
    if (last) {
      last.text += `\n\n${text}`;
      last.endLine = headings.at(-1)?.endLine ?? last.endLine;
      last.headings.push(...headings.map((item) => item.text));
    } else units.push({ text, startLine: headings[0].startLine, endLine: headings.at(-1)?.endLine ?? headings[0].endLine, sectionStart: true, headings: headings.map((item) => item.text), kind: 'heading', leading: headings.length });
  }
  return units;
}
