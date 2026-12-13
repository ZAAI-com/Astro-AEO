// @ts-check
import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { IndexNowInvocationError, attachWarnings, errorMessage, writePrivateFile } from './indexnow-io.js';

/** The version of the `indexnow submit --json` object. A breaking change to its fields raises it. */
export const INDEXNOW_SUBMIT_JSON_VERSION = 1;

/**
 * What `indexnow submit` reports. Only counts, the strict flag and the warnings that
 * already go to stderr: `submitIndexNow` keeps keys, secret-derived paths and POST
 * bodies out of all of them, so neither output can carry one.
 * @typedef {{ submitted: number; pending: number; strictFailure: boolean; warnings: string[] }} SubmitOutcome
 */

/**
 * The `--json` output: exactly one object, then a newline.
 * @param {SubmitOutcome} result
 */
export function formatSubmitJson(result) {
  const report = {
    version: INDEXNOW_SUBMIT_JSON_VERSION,
    submitted: result.submitted,
    pending: result.pending,
    strictFailure: result.strictFailure,
    warnings: [...result.warnings],
  };
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** Plain text in a Markdown line: no control characters, no markup. @param {string} value */
function inline(value) {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu, ' ').replace(/[\\`*_{}[\]<>|#~&]/g, (character) => `\\${character}`);
}

/**
 * A short Markdown summary for a CI step summary such as `$GITHUB_STEP_SUMMARY`.
 * @param {SubmitOutcome} result
 */
export function formatSubmitSummary(result) {
  const outcome = result.strictFailure ? 'failed (strict)' : result.warnings.length > 0 ? 'completed with warnings' : 'completed';
  return summary(`${result.submitted} URL(s) submitted, ${result.pending} pending: ${outcome}.`, result.warnings);
}

/**
 * The summary of a run that stopped with an error (exit 2). It gives no counts: an error can
 * follow origins that were already submitted. The message is the one stderr shows, and
 * `submitIndexNow` keeps keys and secret-derived paths out of it.
 * @param {string} message @param {readonly string[]} warnings
 */
export function formatFailedSubmitSummary(message, warnings) {
  return summary(`Submission stopped with an error (exit 2): ${inline(message)}`, warnings);
}

/** @param {string} outcome a Markdown-safe line @param {readonly string[]} warnings */
function summary(outcome, warnings) {
  const lines = ['# Astro-AEO IndexNow submission', '', outcome, ''];
  if (warnings.length > 0) {
    lines.push('Warnings:', '', ...warnings.map((warning) => `- ${inline(warning)}`), '');
  }
  return lines.join('\n');
}

/**
 * Resolve `--summary-output` before anything is submitted. The file may not be the
 * queue, the journal `submit` keeps beside it, or anything in the private state
 * folder, so a summary can never replace a queue, a ledger or a journal. The paths
 * are compared where they land, so a linked folder on the way cannot hide one.
 * @param {string} value
 * @param {{ cwd: string; queueFile: string }} context
 */
export function resolveSummaryOutput(value, context) {
  if (value.trim() === '' || value.includes('\0')) throw new IndexNowInvocationError('--summary-output needs a file path');
  const target = resolve(context.cwd, value);
  const landing = landsAt(target);
  const queue = resolve(context.queueFile);
  const state = relative(canonical(join(resolve(context.cwd), '.astro', 'aeo-cache', 'indexnow')).toLowerCase(), landing);
  const inState = state === '' || (state !== '..' && !state.startsWith(`..${sep}`) && !isAbsolute(state));
  if (inState || [queue, join(dirname(queue), 'progress-v1.json')].some((path) => landsAt(path) === landing)) {
    throw new IndexNowInvocationError('--summary-output must not name the IndexNow queue or a file in the IndexNow state folder');
  }
  return target;
}

/**
 * Where a write to `file` lands, in lower case for comparing: its folder canonical, then its own
 * name as given. The name is not followed, because the write renames over a link there.
 * @param {string} file an absolute path
 */
function landsAt(file) {
  return join(canonical(dirname(file)), basename(file)).toLowerCase();
}

/**
 * An absolute path with the links in its existing part followed: the deepest existing ancestor
 * resolved (in its on-disk letter case where the platform reports it), then the rest as given.
 * @param {string} path
 */
function canonical(path) {
  /** @type {string[]} */
  const rest = [];
  for (let current = path; ; current = dirname(current)) {
    try {
      return join(realpathSync.native(current), ...rest);
    } catch {
      if (dirname(current) === current) return path;
      rest.unshift(basename(current));
    }
  }
}

/**
 * Write the summary the way `audit --summary-output` does: a sibling temporary
 * file renamed into place, so a reader never sees half a file. A failure is
 * returned as a warning: the submission has already happened, so it does not
 * change the exit status.
 * @param {string} file
 * @param {SubmitOutcome} result
 * @returns {string | undefined} a warning when the file could not be written
 */
export function writeSubmitSummary(file, result) {
  return writeSummary(file, formatSubmitSummary(result));
}

/**
 * Write the summary of a run that stopped with an error, so a step that continues on error
 * still shows why. The error's warnings are listed; a summary that cannot be written adds one
 * more to the error, which keeps its exit status.
 * @param {string} file
 * @param {unknown} error what `submitIndexNow` threw
 * @returns {unknown} the error to rethrow
 */
export function writeFailedSubmitSummary(file, error) {
  const warnings = /** @type {{ warnings?: unknown } | null | undefined} */ (error)?.warnings;
  const listed = Array.isArray(warnings) ? warnings.map(String) : [];
  const warning = writeSummary(file, formatFailedSubmitSummary(errorMessage(error), listed));
  return warning ? attachWarnings(error, [warning]) : error;
}

/** @param {string} file @param {string} text @returns {string | undefined} */
function writeSummary(file, text) {
  try {
    writePrivateFile(file, text);
    return undefined;
  } catch (error) {
    return `IndexNow could not write the --summary-output file: ${errorMessage(error)}`;
  }
}
