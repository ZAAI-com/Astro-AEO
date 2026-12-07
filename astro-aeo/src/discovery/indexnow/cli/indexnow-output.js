// @ts-check
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { IndexNowInvocationError, errorMessage, writePrivateFile } from './indexnow-io.js';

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
  const lines = ['# Astro-AEO IndexNow submission', '', `${result.submitted} URL(s) submitted, ${result.pending} pending: ${outcome}.`, ''];
  if (result.warnings.length > 0) {
    lines.push('Warnings:', '', ...result.warnings.map((warning) => `- ${inline(warning)}`), '');
  }
  return lines.join('\n');
}

/**
 * Resolve `--summary-output` before anything is submitted. The file may not be the
 * queue, the journal `submit` keeps beside it, or anything in the private state
 * folder, so a summary can never replace a queue, a ledger or a journal.
 * @param {string} value
 * @param {{ cwd: string; queueFile: string }} context
 */
export function resolveSummaryOutput(value, context) {
  if (value.trim() === '' || value.includes('\0')) throw new IndexNowInvocationError('--summary-output needs a file path');
  const target = resolve(context.cwd, value);
  const queue = resolve(context.queueFile);
  const state = relative(join(resolve(context.cwd), '.astro', 'aeo-cache', 'indexnow'), target);
  const inState = state === '' || (state !== '..' && !state.startsWith(`..${sep}`) && !isAbsolute(state));
  if (inState || [queue, join(dirname(queue), 'progress-v1.json')].some((path) => path.toLowerCase() === target.toLowerCase())) {
    throw new IndexNowInvocationError('--summary-output must not name the IndexNow queue or a file in the IndexNow state folder');
  }
  return target;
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
  try {
    writePrivateFile(file, formatSubmitSummary(result));
    return undefined;
  } catch (error) {
    return `IndexNow could not write the --summary-output file: ${errorMessage(error)}`;
  }
}
