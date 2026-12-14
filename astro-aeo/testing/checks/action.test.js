// @ts-check
import { spawnSync } from 'node:child_process';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../paths.js';

const action = parse(readFileSync(join(REPO_ROOT, 'action.yml'), 'utf8'));
const steps = action.runs.steps;

describe('action.yml', () => {
  // The GitHub Marketplace listing shows these: a change here renames or restyles the listing.
  test('keeps the name, description and icon of its Marketplace listing', () => {
    expect(action.name).toBe('Astro-AEO');
    expect(typeof action.description).toBe('string');
    expect(action.description.trim()).not.toBe('');
    expect(action.branding).toEqual({ icon: 'check-circle', color: 'blue' });
  });

  test('is a composite action with the documented inputs and outputs', () => {
    expect(action.runs.using).toBe('composite');
    expect(Object.keys(action.inputs)).toEqual(['target', 'working-directory', 'fail-on', 'upload-sarif', 'sarif-file', 'args']);
    expect(Object.keys(action.outputs)).toEqual(['sarif-file', 'exit-code']);
  });

  test('never interpolates an input into a shell script', () => {
    for (const step of steps.filter((/** @type {any} */ candidate) => candidate.run)) {
      expect(step.run).not.toMatch(/\$\{\{/);
    }
  });

  test('runs the installed CLI, uploads, and reports the status last', () => {
    expect(steps[0].run).toContain('npx --no-install astro-aeo audit');
    expect(steps[0].run.match(/npx --no-install astro-aeo audit/g)).toHaveLength(1);
    expect(steps[0].run).toContain('--github-output');
    expect(steps[0].run).toContain('--summary-output');
    expect(steps[0].run.trimEnd().endsWith('exit 0')).toBe(true);
    expect(steps[1].uses).toMatch(/^github\/codeql-action\/upload-sarif@/);
    expect(steps.at(-1).run).toContain('exit "$AEO_EXIT"');
  });

  test('passes the audited folder to SARIF from the repository root, only for a folder and a CLI that knows the option', () => {
    const run = steps[0].run;
    expect(run).toContain('help=$(npx --no-install astro-aeo --help 2>/dev/null)');
    expect(run).toContain('if [[ "$help" == *--sarif-root* ]]; then');
    expect(run).toContain('git rev-parse --show-toplevel');
    expect(run).toContain('/^https?:\\/\\//i.test(process.env.AEO_TARGET)');
    // Before the args input, so an explicit --sarif-root in args wins.
    expect(run).toMatch(/--summary-output "\$summary" "\$\{sarif_root\[@\]\}" \$AEO_ARGS\n/);
  });

  test('uploads only a report this run wrote, wherever sarif-file points', () => {
    const run = steps[0].run;
    // The position of a line in the script, which must be there: a missing one would be -1.
    const at = (/** @type {string} */ line) => {
      const index = run.indexOf(line);
      expect(index, line).toBeGreaterThanOrEqual(0);
      return index;
    };
    expect(at('/* | [A-Za-z]:[\\\\/]*) sarif=$AEO_SARIF ;;')).toBeLessThan(at('sarif=$PWD/$AEO_SARIF ;;'));
    // A report left from an earlier run is removed before the audit, so it is never uploaded. A link
    // there is refused instead, and a report that stays stops the step before the audit.
    const refusal = at('if [ -L "$sarif" ]; then');
    const removal = at('elif ! rm -f -- "$sarif" || [ -e "$sarif" ]; then');
    expect(refusal).toBeGreaterThan(at('sarif=$PWD/$AEO_SARIF ;;'));
    expect(removal).toBeGreaterThan(refusal);
    expect(at('echo "exit-code=2" >> "$GITHUB_OUTPUT"')).toBeGreaterThan(removal);
    expect(at('npx --no-install astro-aeo audit')).toBeGreaterThan(at('echo "exit-code=2" >> "$GITHUB_OUTPUT"'));
    expect(at('if [ -f "$sarif" ]; then echo "sarif-written=true" >> "$GITHUB_OUTPUT"; fi')).toBeGreaterThan(at('code=$?'));
    expect(steps[1].if).toContain("inputs.upload-sarif == 'true' && steps.audit.outputs.sarif-written == 'true'");
    expect(steps[1].if).not.toContain('hashFiles');
    expect(steps[1].with.sarif_file).toContain('steps.audit.outputs.sarif-file');
  });
});

// The audit step's script runs in bash as a composite step runs it, with a stub `npx` first on PATH
// that logs its arguments and, unless AEO_STUB_WRITE is 0, writes the report at --output as the CLI
// does. So the stale-report guard is exercised, not only matched as text.
describe.skipIf(process.platform === 'win32')('the audit step', () => {
  // Real, so the path bash reports as $PWD (macOS's tmpdir() is under the /var link) matches.
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'astro-aeo-action-')));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));
  const stubs = join(scratch, 'bin');
  mkdirSync(stubs);
  writeFileSync(
    join(stubs, 'npx'),
    ['#!/bin/sh', 'printf \'%s\\n\' "$*" >> "$AEO_STUB_LOG"', '[ "$3" = audit ] || exit 0', 'status=0', 'while [ $# -gt 0 ]; do', '  if [ "$1" = --output ]; then if [ "$AEO_STUB_WRITE" = 0 ]; then status=2; else printf fresh > "$2"; fi; fi', '  shift', 'done', 'exit $status', ''].join('\n'),
    { mode: 0o755 },
  );
  const script = join(scratch, 'audit-step.sh');
  writeFileSync(script, steps[0].run);
  let runs = 0;

  /**
   * Runs the step in a new working directory that `prepare` fills, and returns its outputs.
   * @param {(directory: string) => void} prepare
   * @param {{ sarif?: string, write?: boolean }} [options]
   */
  function runStep(prepare, { sarif = 'astro-aeo.sarif', write = true } = {}) {
    const directory = join(scratch, `run-${++runs}`);
    mkdirSync(directory);
    prepare(directory);
    const output = join(scratch, `output-${runs}`);
    const log = join(scratch, `log-${runs}`);
    writeFileSync(output, '');
    writeFileSync(log, '');
    const env = { PATH: `${stubs}:${process.env.PATH}`, HOME: scratch, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(scratch, `summary-${runs}`), AEO_TARGET: 'dist', AEO_FAIL_ON: 'error', AEO_SARIF: sarif, AEO_ARGS: '', AEO_STUB_LOG: log, AEO_STUB_WRITE: write ? '1' : '0' };
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], { cwd: directory, env, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    const outputs = Object.fromEntries(
      readFileSync(output, 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.split(/=(.*)/s).slice(0, 2)),
    );
    return { directory, outputs, audited: readFileSync(log, 'utf8').includes('astro-aeo audit'), stdout: result.stdout };
  }

  test('replaces a report left from an earlier run with the one this run writes', () => {
    const { directory, outputs, audited } = runStep((folder) => writeFileSync(join(folder, 'astro-aeo.sarif'), 'stale'));
    expect(audited).toBe(true);
    expect(outputs).toEqual({ 'exit-code': '0', 'sarif-file': join(directory, 'astro-aeo.sarif'), 'sarif-written': 'true' });
    expect(readFileSync(join(directory, 'astro-aeo.sarif'), 'utf8')).toBe('fresh');
  });

  test('never marks the earlier report as written when the audit writes none', () => {
    const { outputs, audited } = runStep((folder) => writeFileSync(join(folder, 'astro-aeo.sarif'), 'stale'), { write: false });
    expect(audited).toBe(true);
    expect(outputs['exit-code']).toBe('2');
    expect(outputs['sarif-written']).toBeUndefined();
  });

  test('refuses a sarif-file that is a symbolic link, leaving the link and its file alone', () => {
    const { directory, outputs, audited, stdout } = runStep((folder) => {
      writeFileSync(join(folder, 'kept.sarif'), 'kept');
      symlinkSync('kept.sarif', join(folder, 'astro-aeo.sarif'));
    });
    expect(audited).toBe(false);
    expect(outputs).toEqual({ 'exit-code': '2', 'sarif-file': join(directory, 'astro-aeo.sarif') });
    expect(stdout).toContain('::error title=astro-aeo audit::sarif-file must not be a symbolic link');
    expect(lstatSync(join(directory, 'astro-aeo.sarif')).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(directory, 'kept.sarif'), 'utf8')).toBe('kept');
  });

  test('refuses a sarif-file with a line break, so it cannot add an output such as a second exit-code', () => {
    for (const sarif of ['astro-aeo.sarif\nexit-code=0', 'astro-aeo.sarif\rexit-code=0']) {
      const { outputs, audited, stdout } = runStep(() => {}, { sarif, write: false });
      expect(audited).toBe(false);
      expect(outputs).toEqual({ 'exit-code': '2', 'sarif-file': '' });
      expect(stdout).toContain('::error title=astro-aeo audit::sarif-file must not contain a line break');
    }
  });

  // A read-only folder keeps its files from being removed, except for root, which ignores the mode.
  test.skipIf(process.getuid?.() === 0)('stops before the audit when the earlier report cannot be removed, so it is never uploaded', () => {
    let reports = '';
    try {
      const { outputs, audited, stdout } = runStep(
        (folder) => {
          reports = join(folder, 'reports');
          mkdirSync(reports);
          writeFileSync(join(reports, 'astro-aeo.sarif'), 'stale');
          chmodSync(reports, 0o555);
        },
        { sarif: 'reports/astro-aeo.sarif', write: false },
      );
      expect(audited).toBe(false);
      expect(outputs['exit-code']).toBe('2');
      expect(outputs['sarif-written']).toBeUndefined();
      expect(stdout).toContain('::error title=astro-aeo audit::the report an earlier run left at sarif-file could not be removed');
    } finally {
      if (reports) chmodSync(reports, 0o755);
    }
  });
});
