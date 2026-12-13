// @ts-check
import { PROJECT_FILE, validLocation } from '../../finding.js';
import { printable } from '../../../cli/formatting.js';
import { repositoryPath } from './repository-path.js';

const COMMANDS = Object.freeze({ error: 'error', warning: 'warning', info: 'notice' });

/** Workflow command data. @param {string} value */
function data(value) {
  return printable(value).replace(/%/g, '%25');
}

/** Workflow command property: `:` and `,` also delimit. @param {string} value */
function property(value) {
  return data(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/**
 * GitHub Actions annotations. GitHub reads an annotation's `file` from the repository root, so with
 * `sarifRoot` (the build root's path from the repository root) each file is written from there, as
 * SARIF writes it; without it, relative to the audited build root. A file that has no such path
 * gets no `file`; a build diagnostic's source file outside the repository is named in the message.
 *
 * @param {import('../../../../entries/index.js').AuditReportV1} report
 * @param {{ sarifRoot?: string }} [options]
 */
export function renderGithub(report, options = {}) {
  const lines = report.findings.map((finding) => {
    const file = !finding.file ? undefined : options.sarifRoot === undefined ? finding.file.replace(/^\//, '') : repositoryPath(finding, options.sarifRoot);
    // A page URL, or a source file the repository does not hold, is named in the message.
    const where = file !== undefined ? undefined : !finding.file ? finding.url : /** @type {any} */ (finding)[PROJECT_FILE] === true ? finding.file : undefined;
    const properties = [`title=${property(finding.ruleId)}`];
    if (file !== undefined) properties.unshift(`file=${property(file)}`);
    if (file !== undefined && validLocation(finding.location)) {
      const location = /** @type {import('../../../../entries/index.js').SourceLocation} */ (finding.location);
      properties.push(`line=${location.line}`);
      if (location.column) properties.push(`col=${location.column}`);
      if (location.endLine) properties.push(`endLine=${location.endLine}`);
      if (location.endColumn) properties.push(`endColumn=${location.endColumn}`);
    }
    return `::${COMMANDS[finding.severity]} ${properties.join(',')}::${data(finding.message + (where ? ' (' + where + ')' : ''))}`;
  });
  const { errors, warnings, infos } = report.summary;
  lines.push(`astro-aeo audit: ${errors} error(s), ${warnings} warning(s), ${infos} note(s)`);
  return `${lines.join('\n')}\n`;
}
