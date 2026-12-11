// @ts-check

/** How many findings of one rule the formats for people show before the rest collapse into one line. */
export const SHOWN_PER_RULE = 5;

/** Where the full list is: the formats that never collapse. */
export const FULL_LIST_HINT = 'full list: --format json';

/**
 * @typedef {import('../../../../entries/index.js').Finding} Finding
 * @typedef {{ finding: Finding } | { ruleId: string; hidden: number }} CollapsedEntry
 */

/**
 * The report's findings in their order, with each rule ID of each category cut to its first
 * `SHOWN_PER_RULE` findings. One `{ ruleId, hidden }` entry follows the last one shown and
 * counts the rest. The report itself is untouched: this only shapes what a person reads.
 *
 * @param {readonly Finding[]} findings
 * @returns {CollapsedEntry[]}
 */
export function collapseFindings(findings) {
  /** @type {Map<string, number>} */
  const totals = new Map();
  for (const finding of findings) totals.set(key(finding), (totals.get(key(finding)) ?? 0) + 1);
  /** @type {Map<string, number>} */
  const shown = new Map();
  /** @type {CollapsedEntry[]} */
  const entries = [];
  for (const finding of findings) {
    const id = key(finding);
    const count = shown.get(id) ?? 0;
    if (count >= SHOWN_PER_RULE) continue;
    shown.set(id, count + 1);
    entries.push({ finding });
    const total = /** @type {number} */ (totals.get(id));
    if (count + 1 === SHOWN_PER_RULE && total > SHOWN_PER_RULE) entries.push({ ruleId: finding.ruleId, hidden: total - SHOWN_PER_RULE });
  }
  return entries;
}

/** @param {Finding} finding */
function key(finding) {
  return `${finding.category}\n${finding.ruleId}`;
}
