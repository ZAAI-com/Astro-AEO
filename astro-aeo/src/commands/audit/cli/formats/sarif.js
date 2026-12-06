// @ts-check
import { PROJECT_FILE, validLocation } from '../../finding.js';

const LEVELS = Object.freeze({ error: 'error', warning: 'warning', info: 'note' });

/**
 * SARIF 2.1.0. Only a finding with a file gets a physical location, and a page
 * URL is not a file. By default `uri` is relative to the audited build root
 * (`AUDITROOT`). GitHub code scanning reads `uri` alone, relative to the
 * repository root, so with `sarifRoot` (the build root's path from the
 * repository root) every `uri` is written from the repository root instead, under
 * `%SRCROOT%`: build output below `sarifRoot`, a build diagnostic's source file
 * below its parent folder, the project root the audit read the manifests from.
 *
 * @param {import('../../../../entries/index.js').AuditReportV1} report
 * @param {{ sarifRoot?: string }} [options]
 */
export function renderSarif(report, options = {}) {
  const repository = options.sarifRoot !== undefined;
  /** @type {Map<string, import('../../../../entries/index.js').Finding>} */
  const rules = new Map();
  for (const finding of report.findings) if (!rules.has(finding.ruleId)) rules.set(finding.ruleId, finding);
  const ruleIds = [...rules.keys()];
  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        columnKind: 'utf16CodeUnits',
        // No `uri`: SARIF lets a producer omit a base's absolute location, and code scanning never reads it.
        ...(repository ? { originalUriBaseIds: { '%SRCROOT%': { description: { text: 'The repository root. Every uri is relative to it.' } } } } : {}),
        tool: {
          driver: {
            name: 'astro-aeo',
            version: report.tool.version,
            informationUri: 'https://github.com/ZAAI-com/Astro-AEO',
            rules: [...rules.values()].map((sample) => ({
              id: sample.ruleId,
              shortDescription: { text: sample.ruleId },
              ...(sample.helpUrl ? { helpUri: sample.helpUrl } : {}),
              properties: { category: sample.category },
            })),
          },
        },
        results: report.findings.map((finding) => {
          const file = finding.file && repository ? repositoryPath(finding, /** @type {string} */ (options.sarifRoot)) : finding.file;
          return {
            ruleId: finding.ruleId,
            ruleIndex: ruleIds.indexOf(finding.ruleId),
            level: LEVELS[finding.severity],
            message: { text: finding.message },
            ...(file !== undefined && file !== ''
              ? {
                  locations: [
                    {
                      physicalLocation: {
                        artifactLocation: {
                          uri: encodeURI(repository ? file : file.replace(/^\//, ''))
                            .replace(/\?/g, '%3F')
                            .replace(/#/g, '%23'),
                          uriBaseId: repository ? '%SRCROOT%' : 'AUDITROOT',
                        },
                        ...(validLocation(finding.location) && finding.location
                          ? {
                              region: {
                                startLine: finding.location.line,
                                ...(finding.location.column ? { startColumn: finding.location.column } : {}),
                                ...(finding.location.endLine ? { endLine: finding.location.endLine } : {}),
                                ...(finding.location.endColumn ? { endColumn: finding.location.endColumn } : {}),
                              },
                            }
                          : {}),
                      },
                    },
                  ],
                }
              : {}),
            properties: {
              category: finding.category,
              ...(repository && finding.file && !file ? { file: finding.file } : {}),
              ...(finding.url ? { url: finding.url } : {}),
              ...(finding.locationSource ? { locationSource: finding.locationSource } : {}),
              ...(!finding.file && validLocation(finding.location) ? { auditedRegion: finding.location } : {}),
              ...(finding.evidence ? { evidence: finding.evidence } : {}),
            },
          };
        }),
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}

/**
 * The finding's file from the repository root, or `undefined` when it lies
 * outside the repository (a source file when the build root is the repository
 * root). `sarifRoot` is already normalized: no `.`, `..` or empty segment.
 *
 * @param {import('../../../../entries/index.js').Finding} finding
 * @param {string} sarifRoot
 */
function repositoryPath(finding, sarifRoot) {
  const file = /** @type {string} */ (finding.file);
  const projectFile = /** @type {any} */ (finding)[PROJECT_FILE] === true;
  // A source path may come from Windows; a build file name keeps any backslash.
  const segments = (projectFile ? file.replaceAll('\\', '/') : file).split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.includes('..')) return undefined;
  const root = sarifRoot === '' ? [] : sarifRoot.split('/');
  if (projectFile && root.length === 0) return undefined;
  return [...(projectFile ? root.slice(0, -1) : root), ...segments].join('/');
}
