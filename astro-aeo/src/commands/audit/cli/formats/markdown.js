// @ts-check
import { place, printable } from '../../../cli/formatting.js';
import { FULL_LIST_HINT, collapseFindings } from './collapse.js';

/** Escape what would otherwise become Markdown or HTML inside a table cell. @param {string} value */
function cell(value) {
  return printable(value).replace(/[\\`*_{}[\]<>|#~&]/g, (character) => `\\${character}`);
}

/** @param {import('../../../../entries/index.js').AuditReportV1} report */
export function renderMarkdown(report) {
  const { errors, warnings, infos, pagesChecked } = report.summary;
  const lines = ['# Astro-AEO audit', '', `Target: ${cell(report.target.value)}. ${errors} error(s), ${warnings} warning(s), ${infos} note(s) across ${pagesChecked} page(s).`, ''];
  if (report.scores) {
    lines.push(`Readiness (advisory, ${report.scores.rubric}): **${report.scores.overall ?? 'unknown'}**`, '', '| Category | Score | Findings |', '|---|---:|---:|');
    for (const entry of report.scores.categories) lines.push(`| ${entry.category} | ${entry.score} | ${entry.findings} |`);
    lines.push('');
    if (report.scores.applicability) for (const entry of report.scores.applicability.filter((item) => item.status !== 'applicable')) lines.push('- ' + entry.category + ': ' + entry.status + ' (' + cell(entry.reason) + ')');
    lines.push('');
  }
  if (report.findings.length > 0) {
    lines.push('| Severity | Rule | Where | Message |', '|---|---|---|---|');
    for (const entry of collapseFindings(report.findings)) {
      if (!('finding' in entry)) {
        lines.push(`| ${entry.severity} | ${cell(entry.ruleId)} |  | ${cell(`... and ${entry.hidden} more (${FULL_LIST_HINT})`)} |`);
        continue;
      }
      const { finding } = entry;
      // Only the registry's own https help links become links, as in the HTML format.
      const rule = finding.helpUrl?.startsWith('https://') ? `[${cell(finding.ruleId)}](${finding.helpUrl})` : cell(finding.ruleId);
      lines.push(`| ${finding.severity} | ${rule} | ${cell(place(finding))} | ${cell(finding.message)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
