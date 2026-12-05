// @ts-check
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../paths.js';

const directory = join(REPO_ROOT, '.github/workflows');
const workflows = readdirSync(directory)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, workflow: parse(readFileSync(join(directory, name), 'utf8')) }));

// The composite action that sets up every job: pnpm, Node, the optional Deno and Bun, and the install.
const HELPER = '.github/actions/setup-ci/action.yml';
const HELPER_USE = './.github/actions/setup-ci';
const helper = parse(readFileSync(join(REPO_ROOT, HELPER), 'utf8'));

/** The three jobs that run the adapter runtime contract on Deno and Bun, and so ask the helper for them. */
const RUNTIME_JOBS = ['W1-Test.yml#adapter-runtime', 'W1-Test.yml#release-readiness', 'W2-Release.yml#publish'];

/**
 * Steps of an action name, `owner/repo@ref`, in the workflows and in the helper.
 *
 * @param {string} action
 * @param {{ from?: 'workflows' | 'helper' }} [options] Where to look; both by default.
 */
function setupSteps(action, { from } = {}) {
  const matches = (/** @type {any} */ step) => String(step.uses ?? '').startsWith(`${action}@`);
  const inWorkflows = workflows.flatMap(({ name, workflow }) => Object.entries(workflow.jobs ?? {}).flatMap(([jobId, /** @type {any} */ job]) => (job.steps ?? []).filter(matches).map((/** @type {any} */ step) => ({ name, job: `${name}#${jobId}`, with: step.with ?? {}, if: step.if }))));
  const inHelper = helper.runs.steps.filter(matches).map((/** @type {any} */ step) => ({ name: HELPER, job: HELPER, with: step.with ?? {}, if: step.if }));
  return from === 'workflows' ? inWorkflows : from === 'helper' ? inHelper : [...inWorkflows, ...inHelper];
}

/** Jobs of the workflows that use the helper, with their steps. */
function helperJobs() {
  return workflows.flatMap(({ name, workflow }) =>
    Object.entries(workflow.jobs ?? {})
      .map(([jobId, /** @type {any} */ job]) => ({ job: `${name}#${jobId}`, steps: /** @type {any[]} */ (job.steps ?? []) }))
      .filter(({ steps }) => steps.some((step) => step.uses === HELPER_USE)),
  );
}

describe('GitHub workflows', () => {
  // The adapter runtime contract requires the exact kit/config/.tool-versions Deno and Bun.
  // A floating install passes until the next release, then fails the tag gate.
  test.each([
    ['Deno', 'denoland/setup-deno', 'deno'],
    ['Bun', 'oven-sh/setup-bun', 'bun'],
  ])('install %s only from the kit/config/.tool-versions pin', (_label, action, key) => {
    const steps = setupSteps(action);
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step, step.name).toMatchObject({ with: { [`${key}-version-file`]: 'kit/config/.tool-versions' } });
      expect(step.with, step.name).not.toHaveProperty(`${key}-version`);
    }
  });

  // CI runs on the Node pinned in kit/config/.tool-versions, so a run is reproducible and Renovate
  // owns the upgrade. The helper installs that Node; only a matrix leg, which tests one Node on
  // purpose, names a version, in the workflow.
  test('install Node only from the kit/config/.tool-versions pin or a matrix leg', () => {
    const steps = setupSteps('actions/setup-node');
    const pinned = steps.filter((step) => !String(step.with['node-version'] ?? '').includes('matrix.'));
    expect(pinned.length).toBeGreaterThan(0);
    for (const step of pinned) {
      expect(step, step.job).toMatchObject({ with: { 'node-version-file': 'kit/config/.tool-versions' } });
      expect(step.with, step.job).not.toHaveProperty('node-version');
    }
    const helperSteps = setupSteps('actions/setup-node', { from: 'helper' });
    expect(helperSteps).toHaveLength(1);
    expect(helperSteps[0].with).toMatchObject({ 'node-version-file': 'kit/config/.tool-versions' });
    expect(helperSteps[0].with).not.toHaveProperty('node-version');
    for (const step of setupSteps('actions/setup-node', { from: 'workflows' })) {
      expect(String(step.with['node-version'] ?? ''), `${step.job} sets up Node outside the helper without a matrix leg`).toContain('matrix.');
    }
  });

  // Setup lives in the helper, so a workflow that sets up pnpm, Deno or Bun itself has bypassed it.
  test.each(['pnpm/action-setup', 'denoland/setup-deno', 'oven-sh/setup-bun'])('set up %s only in the setup-ci helper', (action) => {
    expect(setupSteps(action, { from: 'workflows' }).map((step) => step.job)).toEqual([]);
    expect(setupSteps(action, { from: 'helper' })).toHaveLength(1);
  });

  // Every job that runs the Deno contract must also be able to run the Bun one.
  test('set up Bun wherever Deno is set up', () => {
    /** @param {string} action */
    const jobs = (action) => [...new Set(setupSteps(action).map((step) => step.job))].sort();
    expect(jobs('denoland/setup-deno').length).toBeGreaterThan(0);
    expect(jobs('oven-sh/setup-bun')).toEqual(jobs('denoland/setup-deno'));
  });

  test('the helper sets up Bun wherever it sets up Deno, and both only when asked for runtimes', () => {
    const deno = setupSteps('denoland/setup-deno', { from: 'helper' });
    const bun = setupSteps('oven-sh/setup-bun', { from: 'helper' });
    // biome-ignore lint/suspicious/noTemplateCurlyInString: workflow expression syntax under test
    expect(deno.map((step) => step.if)).toEqual(["${{ inputs.runtimes == 'true' }}"]);
    expect(bun.map((step) => step.if)).toEqual(deno.map((step) => step.if));
    expect(helper.inputs.runtimes.default).toBe('false');
  });
});

// A tag can be moved to other code after review; a commit cannot. Renovate reads the version
// comment to propose updates, so a pin without one is never maintained.
describe('pinned actions', () => {
  const files = [...workflows.map(({ name }) => `.github/workflows/${name}`), HELPER, 'action.yml'];
  // A YAML parser drops comments, so the raw lines are read.
  const uses = files.flatMap((file) =>
    readFileSync(join(REPO_ROOT, file), 'utf8')
      .split('\n')
      .flatMap((line, index) => {
        const match = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/.exec(line);
        return match ? [{ where: `${file}:${index + 1}`, reference: match[1], rest: match[2] }] : [];
      }),
  );

  test('finds the uses lines of every workflow, the helper and the root action', () => {
    expect(uses.length).toBeGreaterThanOrEqual(30);
    expect(new Set(uses.map(({ where }) => where.split(':')[0]))).toEqual(new Set(files));
  });

  test('pins every third-party action to a full commit with the version in a comment', () => {
    for (const { where, reference, rest } of uses) {
      if (reference.startsWith('./')) continue;
      expect(reference, `${where} pins a commit`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
      expect(rest, `${where} names the version`).toMatch(/^\s+# v\d/);
    }
  });
});

describe('setup-ci helper', () => {
  test('is a composite action whose run steps all declare the bash shell', () => {
    expect(helper.runs.using).toBe('composite');
    const runSteps = helper.runs.steps.filter((/** @type {any} */ step) => step.run !== undefined);
    expect(runSteps.length).toBeGreaterThan(0);
    for (const step of runSteps) expect(step.shell, step.name).toBe('bash');
  });

  test('takes the runtimes and registry-url inputs and installs the lockfile last', () => {
    expect(Object.keys(helper.inputs)).toEqual(['runtimes', 'registry-url']);
    expect(helper.inputs['registry-url'].default).toBe('');
    expect(helper.runs.steps.at(-1).run).toBe('pnpm install --frozen-lockfile');
  });

  test('is used by jobs that check out the repository first', () => {
    const jobs = helperJobs();
    expect(jobs.length).toBeGreaterThanOrEqual(11);
    for (const { job, steps } of jobs) {
      const helperIndex = steps.findIndex((step) => step.uses === HELPER_USE);
      const checkoutIndex = steps.findIndex((step) => String(step.uses ?? '').startsWith('actions/checkout@'));
      expect(checkoutIndex, `${job} checks out before the helper`).toBeGreaterThanOrEqual(0);
      expect(checkoutIndex, job).toBeLessThan(helperIndex);
    }
  });

  test('asks for the Deno and Bun runtimes only in the jobs that run the adapter runtime contract', () => {
    const asked = helperJobs()
      .filter(({ steps }) => steps.some((step) => step.uses === HELPER_USE && step.with?.runtimes === 'true'))
      .map(({ job }) => job)
      .sort();
    expect(asked).toEqual(RUNTIME_JOBS);
  });
});
