// @ts-check
import { place, printable } from '../../../cli/formatting.js';
import { FULL_LIST_HINT, collapseFindings } from './collapse.js';

const MARKS = Object.freeze({ error: 'x', warning: '!', info: 'i' });
/** The summary line's words, for the line that counts hidden findings. */
const NOUNS = Object.freeze({ error: 'error(s)', warning: 'warning(s)', info: 'note(s)' });

/** @param {import('../../../../entries/index.js').AuditReportV1} report */
export function renderTerminal(report) {
  /** @type {string[]} */
  const lines = [];
  let category = '';
  for (const entry of collapseFindings(report.findings)) {
    if (!('finding' in entry)) {
      lines.push(printable(`  ... and ${entry.hidden} more ${NOUNS[entry.severity]} [${entry.ruleId}] (${FULL_LIST_HINT})`));
      continue;
    }
    const { finding } = entry;
    if (finding.category !== category) {
      category = finding.category;
      if (lines.length > 0) lines.push('');
      lines.push(category);
    }
    const where = place(finding);
    lines.push(printable(`  ${MARKS[finding.severity]} [${finding.ruleId}] ${finding.message}${where ? ` (${where})` : ''}`));
  }
  if (lines.length > 0) lines.push('');
  if (report.scores) {
    for (const entry of report.scores.categories) lines.push(`  ${entry.category.padEnd(22)}${String(entry.score).padStart(6)}`);
    for (const entry of report.scores.applicability ?? []) {
      if (entry.status !== 'applicable') lines.push(printable(`  ${entry.category}: ${entry.status} (${entry.reason})`));
    }
    lines.push(`  ${'overall (advisory)'.padEnd(22)}${String(report.scores.overall ?? 'unknown').padStart(6)}`, '');
  }
  const { errors, warnings, infos, pagesChecked } = report.summary;
  lines.push(printable(`astro-aeo audit: ${errors} error(s), ${warnings} warning(s), ${infos} note(s) across ${pagesChecked} page(s) in ${report.target.value}`));
  return `${lines.join('\n')}\n`;
}
