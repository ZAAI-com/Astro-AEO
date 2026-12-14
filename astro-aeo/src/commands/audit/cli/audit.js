// @ts-check
import { existsSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UnsafeAuditRootError, auditDist } from '../local.js';
import { AuditTargetError, LIVE_DEFAULTS, auditLive } from '../live.js';
import { createAuditReport } from '../report.js';
import { isUnlinkedDirectory, readRecordedBuild } from '../../../base/output/build/ownership.js';
import { isAuditFormat, renderAuditReport } from './formats/audit-formats.js';
import { sameFile, writeOutput } from '../../cli/io.js';
import { failsGate } from '../../cli/formatting.js';

/** A bad command line or an unreachable target: exit status 2. */
export class AuditInvocationError extends Error {}

const LIVE_ONLY = /** @type {const} */ (['max-pages', 'allow-origin', 'timeout', 'concurrency', 'discovery', 'discovery-base']);

/**
 * Run `astro-aeo audit`. Exit status follows severities only: `0` pass, `1`
 * findings at or above `--fail-on`, `2` for anything thrown as an invocation
 * error. Scores never take part.
 *
 * @param {string[]} args
 * @param {{ version: string; cwd?: string; fetch?: typeof globalThis.fetch }} context
 * @returns {Promise<{ exitCode: 0 | 1; output: string; written?: string }>}
 */
export async function runAudit(args, context) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        format: { type: 'string', default: 'terminal' },
        output: { type: 'string' },
        'github-output': { type: 'string' },
        'summary-output': { type: 'string' },
        discovery: { type: 'boolean' },
        'discovery-base': { type: 'string' },
        'fail-on': { type: 'string', default: 'error' },
        'no-score': { type: 'boolean', default: false },
        base: { type: 'string' },
        'max-pages': { type: 'string' },
        'allow-origin': { type: 'string', multiple: true },
        timeout: { type: 'string' },
        concurrency: { type: 'string' },
        heuristics: { type: 'boolean', default: false },
        'schema-target': { type: 'string', default: 'schema' },
        'sarif-root': { type: 'string' },
        'allow-loopback': { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    throw new AuditInvocationError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) throw new AuditInvocationError('audit accepts at most one distDir or URL');
  const format = values.format ?? 'terminal';
  if (!isAuditFormat(format)) {
    throw new AuditInvocationError('--format must be terminal, json, sarif, html, markdown, github, or junit');
  }
  const failOn = values['fail-on'];
  if (failOn !== 'error' && failOn !== 'warning' && failOn !== 'none') {
    throw new AuditInvocationError('--fail-on must be error, warning, or none');
  }

  const cwd = context.cwd ?? process.cwd();
  const schemaTarget = values['schema-target'];
  if (schemaTarget !== 'schema' && schemaTarget !== 'google') {
    throw new AuditInvocationError('--schema-target must be schema or google');
  }
  // The build the ledger of the project the audit runs in records: its folder (`dist/client`, a
  // Cloudflare 15 assets folder) is the default target and the sign that a target is this project's.
  const recordedBuild = readRecordedBuild(cwd);
  const recorded = recordedBuild?.folder ?? null;
  const target = positionals[0] ?? recorded ?? 'dist';
  const live = /^https?:\/\//i.test(target);
  // GitHub reads SARIF and annotation paths alike from the repository root. An empty
  // --github-output writes nothing (as the exports below skip it), so it does not count.
  if (values['sarif-root'] !== undefined && format !== 'sarif' && format !== 'github' && !values['github-output']) {
    throw new AuditInvocationError('--sarif-root applies only to --format sarif or github, or with --github-output');
  }
  if (values['sarif-root'] !== undefined && live) throw new AuditInvocationError('--sarif-root applies to a build directory, not a URL');
  const sarifRoot = values['sarif-root'] === undefined ? undefined : repositoryPath(values['sarif-root']);
  /** @type {ReturnType<typeof auditDist> & { scope?: import('../../../entries/index.js').AuditCrawlScope }} */
  let result;
  if (live) {
    if (values.base) throw new AuditInvocationError('--base applies to a build directory, not a URL');
    if (values['discovery-base'] && !values.discovery) throw new AuditInvocationError('--discovery-base requires --discovery');
    if (values['discovery-base'] && (!/^\/(?:[^?#\\]*)$/.test(values['discovery-base']) || values['discovery-base'].includes('//') || values['discovery-base'].split('/').some((part) => part === '.' || part === '..') || /%|[\u0000-\u0020]/.test(values['discovery-base'])))
      throw new AuditInvocationError('--discovery-base must be an absolute, decoded deployment path');
    try {
      result = await auditLive(target, {
        discovery: values.discovery,
        discoveryBase: values['discovery-base'],
        heuristics: values.heuristics,
        schemaTarget,
        allowLoopback: values['allow-loopback'],
        maxPages: values['max-pages'] === 'unlimited' ? 'unlimited' : integer('--max-pages', values['max-pages'], LIVE_DEFAULTS.maxPages, 1, Number.MAX_SAFE_INTEGER),
        allowOrigins: values['allow-origin'] ?? [],
        timeout: integer('--timeout', values.timeout, LIVE_DEFAULTS.timeout, 1, 600_000),
        concurrency: integer('--concurrency', values.concurrency, LIVE_DEFAULTS.concurrency, 1, 32),
        toolVersion: context.version,
        ...(context.fetch ? { fetch: context.fetch } : {}),
      });
    } catch (error) {
      if (error instanceof AuditTargetError) throw new AuditInvocationError(error.message);
      throw error;
    }
  } else {
    const used = LIVE_ONLY.find((name) => values[name] !== undefined && (!Array.isArray(values[name]) || values[name].length > 0));
    if (used) throw new AuditInvocationError(`--${used} applies only when the target is a URL`);
    const distDir = resolve(cwd, target);
    if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
      throw new AuditInvocationError(`build directory not found: ${target}`);
    }
    try {
      // The folder the ledger records, however the target spells it (`DIST` for `dist` on a
      // case-insensitive file system), is audited by the recorded path, which the ledger's identity
      // hashes. Its build evidence sits in the project, not always in the folder's parent. A link
      // to it is not that folder: auditDist refuses a build folder reached through a link.
      const recordedDir = recorded === null ? null : resolve(cwd, recorded);
      const isRecorded = recordedDir !== null && sameFolder(recordedDir, distDir) && isUnlinkedDirectory(distDir);
      const projectRoot = isRecorded ? resolve(cwd) : undefined;
      // That build's base path applies to its folder unless --base names another.
      const base = values.base ?? (isRecorded ? recordedBuild?.base : undefined);
      result = auditDist(isRecorded && recordedDir ? recordedDir : distDir, { base, heuristics: values.heuristics, schemaTarget, allowLoopback: values['allow-loopback'], ...(projectRoot ? { projectRoot } : {}) });
    } catch (error) {
      if (error instanceof UnsafeAuditRootError) throw new AuditInvocationError(error.message);
      throw error;
    }
  }

  const report = createAuditReport({
    toolVersion: context.version,
    // Dist targets are relative; public URL targets omit credentials, queries and fragments.
    target: live ? { kind: 'url', value: new URL(target).origin + new URL(target).pathname } : { kind: 'dist', value: relative(cwd, resolve(cwd, target)).split('\\').join('/') || '.' },
    findings: result.findings,
    pagesChecked: result.pagesChecked,
    languageCount: result.languageCount,
    applicability: result.applicability,
    ...(result.scope ? { scope: result.scope } : {}),
    score: !values['no-score'],
  });
  const output = renderAuditReport(report, format, { failOn, ...(sarifRoot !== undefined ? { sarifRoot } : {}) });
  const failed = report.findings.some((finding) => failsGate(finding.severity, failOn));
  // Each extra format renders only when its export is requested.
  const exports = [
    { file: values.output, text: () => output },
    { file: values['github-output'], text: () => renderAuditReport(report, 'github', { failOn, ...(sarifRoot !== undefined ? { sarifRoot } : {}) }) },
    { file: values['summary-output'], text: () => renderAuditReport(report, 'markdown', { failOn }) },
  ].filter((entry) => entry.file);
  const destinations = exports.map((entry) => resolve(cwd, /** @type {string} */ (entry.file)));
  for (let i = 0; i < destinations.length; i++) for (let j = i + 1; j < destinations.length; j++) if (await sameFile(destinations[i], destinations[j])) throw new AuditInvocationError('Audit output files must be distinct.');
  // Render once from a single immutable report, never re-crawl for the Action summary.
  try {
    for (let i = 0; i < exports.length; i++) await writeOutput(destinations[i], exports[i].text());
  } catch {
    throw new AuditInvocationError('Could not safely write audit output.');
  }
  return { exitCode: failed ? 1 : 0, output: values.output ? '' : output, ...(values.output ? { written: resolve(cwd, values.output) } : {}) };
}

/**
 * `--sarif-root`: the build directory's path from the repository root, with POSIX
 * separators and no `.` or empty segment; `''` is the repository root itself. An
 * absolute path, a drive, a URL or a `..` segment could point outside the
 * repository, so each is a usage error.
 *
 * @param {string} value
 */
function repositoryPath(value) {
  const path = value.replaceAll('\\', '/');
  if (path === '' || path.startsWith('/') || /^[A-Za-z][A-Za-z\d+.-]*:/.test(path) || /[\u0000-\u001f\u007f]/.test(path) || path.split('/').includes('..')) {
    throw new AuditInvocationError('--sarif-root must be a path relative to the repository root, without ".." segments (use . for the root itself)');
  }
  return path
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.')
    .join('/');
}

/**
 * @param {string} flag
 * @param {string | undefined} value
 * @param {number} fallback
 * @param {number} minimum
 * @param {number} maximum
 */
function integer(flag, value, fallback, minimum, maximum) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum || number > maximum) {
    const range = maximum === Number.MAX_SAFE_INTEGER ? `${minimum} or more` : `from ${minimum} to ${maximum}`;
    throw new AuditInvocationError(`${flag} must be a whole number ${range}${flag === '--max-pages' ? ', or "unlimited"' : ''}`);
  }
  return number;
}

/**
 * Whether two paths name one folder: the same string, or the same device and file ID, as `DIST` and
 * `dist` do on a case-insensitive file system. Read as bigints, because Windows file IDs can exceed
 * what a number holds exactly.
 * @param {string} a @param {string} b
 */
function sameFolder(a, b) {
  if (a === b) return true;
  try {
    const first = statSync(a, { bigint: true });
    const second = statSync(b, { bigint: true });
    return first.isDirectory() && first.dev === second.dev && first.ino === second.ino;
  } catch {
    return false;
  }
}
