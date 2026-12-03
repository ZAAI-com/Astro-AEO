// @ts-check
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../setup/paths.js';

const directory = join(REPO_ROOT, '.github/workflows');
const workflows = readdirSync(directory)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, workflow: parse(readFileSync(join(directory, name), 'utf8')) }));

/** @param {string} action */
function setupSteps(action) {
  return workflows.flatMap(({ name, workflow }) =>
    Object.entries(workflow.jobs ?? {}).flatMap(([jobId, /** @type {any} */ job]) =>
      (job.steps ?? [])
        .filter((/** @type {any} */ step) => String(step.uses ?? '').startsWith(`${action}@`))
        .map((/** @type {any} */ step) => ({
          name,
          job: `${name}#${jobId}`,
          with: step.with ?? {},
        })),
    ),
  );
}

describe('GitHub workflows', () => {
  // The adapter runtime contract requires the exact .tool-versions Deno and Bun.
  // A floating install passes until the next release, then fails the tag gate.
  test.each([
    ['Deno', 'denoland/setup-deno', 'deno'],
    ['Bun', 'oven-sh/setup-bun', 'bun'],
  ])('install %s only from the .tool-versions pin', (_label, action, key) => {
    const steps = setupSteps(action);
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step, step.name).toMatchObject({
        with: { [`${key}-version-file`]: '.tool-versions' },
      });
      expect(step.with, step.name).not.toHaveProperty(`${key}-version`);
    }
  });

  // CI runs on the Node pinned in .tool-versions, so a run is reproducible and Renovate
  // owns the upgrade. Only a matrix leg, which tests one Node on purpose, names a version.
  test('install Node only from the .tool-versions pin or a matrix leg', () => {
    const steps = setupSteps('actions/setup-node');
    const pinned = steps.filter(
      (step) => !String(step.with['node-version'] ?? '').includes('matrix.'),
    );
    expect(pinned.length).toBeGreaterThan(0);
    for (const step of pinned) {
      expect(step, step.job).toMatchObject({ with: { 'node-version-file': '.tool-versions' } });
      expect(step.with, step.job).not.toHaveProperty('node-version');
    }
  });

  // Every job that runs the Deno contract must also be able to run the Bun one.
  test('set up Bun wherever Deno is set up', () => {
    /** @param {string} action */
    const jobs = (action) => [...new Set(setupSteps(action).map((step) => step.job))].sort();
    expect(jobs('denoland/setup-deno').length).toBeGreaterThan(0);
    expect(jobs('oven-sh/setup-bun')).toEqual(jobs('denoland/setup-deno'));
  });
});
