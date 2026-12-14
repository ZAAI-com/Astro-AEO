#!/usr/bin/env node
// @ts-check
import { parseArgs } from 'node:util';
import { join, resolve } from 'node:path';
import { validateDist } from '../audit/validate.js';
import { formatReport, formatJson } from '../audit/cli/validate-report.js';
import { runReport, ReportInvocationError } from '../reports/run-report.js';
import { prepareIndexNow } from '../../discovery/indexnow/cli/indexnow-prepare.js';
import { submitIndexNow } from '../../discovery/indexnow/cli/indexnow-submit.js';
import { IndexNowInvocationError } from '../../discovery/indexnow/cli/indexnow-io.js';
import { formatSubmitJson, resolveSummaryOutput, writeFailedSubmitSummary, writeSubmitSummary } from '../../discovery/indexnow/cli/indexnow-output.js';
import { AuditInvocationError, runAudit } from '../audit/cli/audit.js';
import { DoctorInvocationError, runDoctor } from '../doctor/doctor.js';
import { FixRefusal, runFix } from '../doctor/fix/fix.js';
import { readPackageVersion } from '../../base/shared/node/package-version.js';

const HELP = `astro-aeo - Answer Engine Optimization for Astro

Usage:
  astro-aeo validate [distDir]   Validate AEO outputs in a build directory (default: ./dist)
  astro-aeo audit [distDir|URL]  Audit a build directory or a deployed site
                               (default: the folder the last build recorded, else ./dist)
  astro-aeo report traffic|changes|inspect|graph|rag [input]
                               Read observations, build evidence, or published artifacts
  astro-aeo doctor [projectDir]  Check how this project is set up to deploy (default: .)
  astro-aeo fix [projectDir]     Make a static host serve .md as text/markdown (dry run by default)
  astro-aeo indexnow prepare [distDir] [--source cache|config] [--input <file>]
                               Prepare the private IndexNow queue
                               (default: the folder the last build recorded, else ./dist)
  astro-aeo indexnow submit [queueFile]
                               Submit pending IndexNow work after deployment
  astro-aeo --help               Show this help
  astro-aeo --version            Show the version

Options for "validate":
  --strict        Treat warnings as errors (exit 1 if any warnings)
  --json          Print a machine-readable JSON report
  --quiet         Suppress warnings in human output
  --base <path>   Site base path, if the build was generated with one

Options for "audit":
  --heuristics                 Include score-neutral editorial advice
  --schema-target <target>     schema (default) or google: provider field checks
  --allow-loopback             On a loopback site (localhost), replace schema URL errors
                               caused only by that origin with one info note
  --format <name>   terminal (default), json, sarif, html, markdown, github, or junit
  --output <file>   Write the report to a file instead of standard output
  --fail-on <level> Exit 1 on findings at this level: error (default), warning, or none
  --no-score        Omit the advisory readiness scores and deductions
  --base <path>     Site base path, for a build directory
  --discovery      URL only: inspect advertised discovery/corpus artifacts
  --discovery-base <path> URL only: deployment base for --discovery
  --github-output <file> Write annotations from the same audit
  --summary-output <file> Write Markdown summary from the same audit
  --sarif-root <path> SARIF and GitHub annotations: the build directory's path from the repository root
  --max-pages <n>   URL only: page cap, or "unlimited" (default: 500)
  --allow-origin <origin>
                    URL only, repeatable: another origin the crawl may follow
  --timeout <ms>    URL only: per-request timeout (default: 10000)
  --concurrency <n> URL only: parallel requests, 1 to 32 (default: 8)

Options for "report":
  --format <name>  terminal, json, markdown or html (graph defaults html; rag defaults jsonl)
  --output <file>  Explicit private export; otherwise stdout (all inputs are read-only)
  traffic [file|-] --from <UTC date> --to <UTC date> --bucket day|minute --weighted
  changes [snapshot] --baseline <file|URL> --fail-on none|added|changed|removed|any
  inspect [project] --dist <dir> --manifest <file> --page <glob> (repeatable)
  graph [JSON-LD file] --type <type> --node <ID> --depth 0|1|2|3
  rag [project] --dist <dir> --manifest <file> --origin <origin> --base <path>
                --max-tokens <n> --page <glob> (repeatable)

Options for "doctor":
  --url <page>      Also probe one deployed page. Without it, local files prove nothing deployed
  --dist <dir>      Build output directory (default: the one the last build recorded, else dist)
  --public-dir <d>  Public directory (default: public)
  --provider <name> Check this host's file instead of detecting one (the names "fix" accepts)
  --print           Print evidence-based manual advice without executing or writing config
  --json            Print a machine-readable report

Options for "fix":
  --write           Apply the change. The current file is backed up under .astro/aeo-backups/
  --provider <name> cloudflare, netlify, vercel or render; nginx, apache, node, workers or deno print a snippet
  --service <name>  render only: the static site service to edit
  --public-dir <d>  Public directory (default: public)

Options for "indexnow prepare":
  --source <mode> Read sanitized cache input (default) or explicitly load config
  --input <file>  Alternate prepare input; valid only with --source cache

Options for "indexnow submit":
  --json                  Print one machine-readable JSON object instead of the summary line
  --summary-output <file> Also write a Markdown summary, for example to $GITHUB_STEP_SUMMARY
`;

await main();

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(HELP);
    process.exit(command ? 0 : 1);
  }

  if (command === '--version' || command === '-v') {
    process.stdout.write(`${readPackageVersion() ?? '0.0.0'}\n`);
    process.exit(0);
  }

  if (command === 'validate') {
    runValidate(argv.slice(1));
    return;
  }

  if (command === 'report') {
    try {
      const result = await runReport(argv.slice(1));
      for (const warning of result.warnings) process.stderr.write('astro-aeo report: warning: ' + warning + '\n');
      process.stdout.write(result.output);
      process.exitCode = result.exitCode;
    } catch (error) {
      process.stderr.write('astro-aeo: ' + (error instanceof ReportInvocationError ? error.message : 'Report could not be produced.') + '\n');
      process.exitCode = 2;
    }
    return;
  }

  if (command === 'audit') {
    try {
      const result = await runAudit(argv.slice(1), { version: readPackageVersion() ?? '0.0.0' });
      if (result.written) process.stderr.write(`astro-aeo audit: wrote ${result.written}\n`);
      process.stdout.write(result.output);
      process.exitCode = result.exitCode;
    } catch (error) {
      // An unexpected failure is not a finding, so it never reports as exit 1.
      const prefix = error instanceof AuditInvocationError ? '' : 'audit failed: ';
      process.stderr.write(`astro-aeo: ${prefix}${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 2;
    }
    return;
  }

  if (command === 'doctor' || command === 'fix') {
    try {
      if (command === 'doctor') {
        const result = await runDoctor(argv.slice(1));
        process.stdout.write(result.output);
        process.exitCode = result.exitCode;
      } else {
        process.stdout.write((await runFix(argv.slice(1))).output);
      }
    } catch (error) {
      const refused = error instanceof DoctorInvocationError || error instanceof FixRefusal;
      process.stderr.write(`astro-aeo: ${refused ? '' : `${command} failed: `}${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 2;
    }
    return;
  }

  if (command === 'indexnow') {
    await runIndexNow(argv.slice(1));
    return;
  }

  process.stderr.write(`astro-aeo: unknown command "${command}"\n\n${HELP}`);
  process.exit(2);
}

/** @param {string[]} args */
async function runIndexNow(args) {
  const action = args[0];
  try {
    if (action === 'prepare') {
      const parsed = parseArgs({
        args: args.slice(1),
        allowPositionals: true,
        options: {
          source: { type: 'string', default: 'cache' },
          input: { type: 'string' },
        },
      });
      if (parsed.positionals.length > 1) throw new IndexNowInvocationError('indexnow prepare accepts at most one distDir');
      if (parsed.values.source !== 'cache' && parsed.values.source !== 'config') {
        throw new IndexNowInvocationError('--source must be cache or config');
      }
      if (parsed.values.input && parsed.values.source !== 'cache') {
        throw new IndexNowInvocationError('--input is valid only with --source cache');
      }
      const result = await prepareIndexNow(parsed.positionals[0] === undefined ? undefined : resolve(parsed.positionals[0]), {
        source: parsed.values.source,
        ...(parsed.values.input ? { input: resolve(parsed.values.input) } : {}),
      });
      for (const warning of result.warnings) process.stderr.write(`astro-aeo: warning: ${warning}\n`);
      process.stdout.write(`astro-aeo indexnow prepare: ${result.operations} URL operation(s) across ${result.origins} origin(s)\n`);
      process.exit(0);
    }
    if (action === 'submit') {
      const parsed = parseArgs({
        args: args.slice(1),
        allowPositionals: true,
        options: {
          json: { type: 'boolean', default: false },
          'summary-output': { type: 'string' },
        },
      });
      if (parsed.positionals.length > 1) throw new IndexNowInvocationError('indexnow submit accepts at most one queueFile');
      const queueFile = resolve(parsed.positionals[0] ?? join('.astro', 'aeo-cache', 'indexnow', 'pending-v1.json'));
      // Checked before anything is submitted, so a bad path is an invocation error.
      const summaryFile = parsed.values['summary-output'] === undefined ? undefined : resolveSummaryOutput(parsed.values['summary-output'], { cwd: process.cwd(), queueFile });
      let result;
      try {
        result = await submitIndexNow(queueFile);
      } catch (error) {
        // A step that continues on error looks green, so the summary still says why it stopped.
        throw summaryFile ? writeFailedSubmitSummary(summaryFile, error) : error;
      }
      const summaryWarning = summaryFile ? writeSubmitSummary(summaryFile, result) : undefined;
      const warnings = summaryWarning ? [...result.warnings, summaryWarning] : result.warnings;
      for (const warning of warnings) process.stderr.write(`astro-aeo: warning: ${warning}\n`);
      process.stdout.write(parsed.values.json ? formatSubmitJson({ ...result, warnings }) : `astro-aeo indexnow submit: ${result.submitted} submitted, ${result.pending} pending\n`);
      process.exit(result.strictFailure ? 1 : 0);
    }
    throw new IndexNowInvocationError('indexnow requires "prepare" or "submit"');
  } catch (error) {
    // A lock-release failure during a failed run arrives attached to the error.
    for (const warning of /** @type {any} */ (error)?.warnings ?? []) {
      process.stderr.write(`astro-aeo: warning: ${warning}\n`);
    }
    if (error instanceof IndexNowInvocationError) {
      process.stderr.write(`astro-aeo: ${error.message}\n`);
      process.exit(2);
    }
    process.stderr.write(`astro-aeo: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
}

/**
 * @param {string[]} args
 */
function runValidate(args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        strict: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        quiet: { type: 'boolean', default: false },
        base: { type: 'string' },
      },
    });
  } catch (err) {
    process.stderr.write(`astro-aeo: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
    return;
  }

  const distDir = resolve(parsed.positionals[0] ?? 'dist');
  const result = validateDist(distDir, { base: parsed.values.base });

  if (parsed.values.json) {
    process.stdout.write(`${formatJson(result)}\n`);
  } else {
    process.stdout.write(`${formatReport(result, { quiet: parsed.values.quiet, strict: parsed.values.strict })}\n`);
  }

  if (!result.ok) process.exit(1);
  if (parsed.values.strict && result.warnings.length > 0) process.exit(1);
  process.exit(0);
}
