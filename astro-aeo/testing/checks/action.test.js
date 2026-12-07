// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../paths.js';

const action = parse(readFileSync(join(REPO_ROOT, 'action.yml'), 'utf8'));
const steps = action.runs.steps;

describe('action.yml', () => {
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
    expect(run).toContain('/* | [A-Za-z]:[\\\\/]*) sarif=$AEO_SARIF ;;');
    // A report left from an earlier run is removed before the audit, so it is never uploaded.
    const removal = run.indexOf('rm -f -- "$sarif"\n');
    expect(removal).toBeGreaterThan(run.indexOf('sarif=$PWD/$AEO_SARIF ;;'));
    expect(removal).toBeLessThan(run.indexOf('npx --no-install astro-aeo audit'));
    expect(run.indexOf('if [ -f "$sarif" ]; then echo "sarif-written=true" >> "$GITHUB_OUTPUT"; fi')).toBeGreaterThan(run.indexOf('code=$?'));
    expect(steps[1].if).toContain("inputs.upload-sarif == 'true' && steps.audit.outputs.sarif-written == 'true'");
    expect(steps[1].if).not.toContain('hashFiles');
    expect(steps[1].with.sarif_file).toContain('steps.audit.outputs.sarif-file');
  });
});
