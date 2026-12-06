#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pnpmCommand } from '../ops/lib/commands.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';

const pkg = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
const args = process.argv.slice(2);
const quick = args.includes('--quick');
const skipPerformance = args.includes('--skip-performance');
const tagIndex = args.indexOf('--tag');
const tag = tagIndex >= 0 ? args[tagIndex + 1] : undefined;
const requireTag = args.includes('--require-tag');
const requireClean = args.includes('--require-clean');
// Writes release/evidence/<version>-compatibility-report.{md,json} with this run's
// step results instead of only checking the surface diff.
const writeCompatReport = args.includes('--compat-report');

if (requireClean) {
  const worktree = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (worktree.status !== 0) throw new Error('Could not inspect the Git worktree before release.');
  if (worktree.stdout.trim()) {
    throw new Error('release:check requires a clean Git checkout when --require-clean is set.');
  }
}

const metadataArgs = ['release/check-release-metadata.mjs'];
if (tag) metadataArgs.push('--tag', tag);
if (requireTag) metadataArgs.push('--require-tag');

// Each step is [name, command, arguments] and runs in the package folder, or
// [name, command, arguments, directory] to run elsewhere. Biome checks the whole
// repository, so its step runs at the workspace root, where the `check` script lives.
/** @type {Array<[string, string, string[], string?]>} */
const steps = [
  ['Formatting and lint rules', 'pnpm', ['run', 'check'], REPO_ROOT],
  ['Configuration schema freshness', 'node', ['ops/generators/check-schema.mjs']],
  ['Migration documentation freshness', 'node', ['testing/checks/check-migration-docs.mjs']],
  ['Examples link the working tree', 'node', ['testing/checks/check-example-links.mjs']],
  ['Package README and LICENSE match their sources', 'node', ['release/sync-package-readme.mjs', '--check']],
  ...(!requireTag ? [['Changeset coverage', 'node', ['release/check-changesets.mjs', '--since', 'origin/main']]] : []),
  ['Release metadata', 'node', metadataArgs],
  ['Current TypeScript declarations', 'pnpm', ['run', 'typecheck']],
  ['Oldest supported TypeScript consumer', 'pnpm', ['run', 'test:types']],
  ['JavaScript/JSDoc consumer', 'pnpm', ['run', 'test:types:js']],
  ['Unit, CLI, and static build tests', 'pnpm', ['test']],
  // The starter, create-astro-aeo (a private repository tool), has its own types and
  // node:test suite, which scaffolds every example; both run from the workspace root through
  // its delegating scripts.
  ['Starter types', 'pnpm', ['run', 'typecheck:starter'], REPO_ROOT],
  ['Starter CLI and scaffolding tests', 'pnpm', ['run', 'test:starter'], REPO_ROOT],
];

if (!quick) {
  for (const script of ['test:dev', 'test:ssr', 'test:trailing', 'test:adapters:build', 'test:adapters:runtime', 'test:edge', 'test:examples', 'benchmark:audit']) {
    if (!pkg.scripts?.[script]) {
      throw new Error(`package.json must define ${JSON.stringify(script)} before release:check can pass`);
    }
  }
  steps.push(
    ['Development-server contract', 'pnpm', ['run', 'test:dev']],
    ['Node adapter contract', 'pnpm', ['run', 'test:ssr']],
    ['Base-path trailing-slash matrix', 'pnpm', ['run', 'test:trailing']],
    ['Adapter build matrix', 'pnpm', ['run', 'test:adapters:build']],
    ['Adapter local-runtime matrix', 'pnpm', ['run', 'test:adapters:runtime']],
    ['Static edge handler in workerd', 'pnpm', ['run', 'test:edge']],
    ['Examples build and audit clean', 'pnpm', ['run', 'test:examples']],
    ['Offline audit of 10,000 pages', 'pnpm', ['run', 'benchmark:audit']],
    ['Adapter bundle baselines', 'node', ['benchmarks/build-benchmark-baselines.mjs']],
    ['Packed tarball install and Astro build', 'node', ['release/package-smoke.mjs']],
    ['Git dependency install and Astro build', 'node', ['release/package-smoke.mjs', '--git']],
    ['Starter scaffolds, builds and audits', 'node', ['release/starter-smoke.mjs']],
    ['IndexNow live transport smoke', 'node', ['release/indexnow-network-smoke.mjs']],
  );
  if (!skipPerformance) {
    steps.push(['Paired project and warm-cache evidence', 'pnpm', ['run', 'benchmark:projects']]);
    steps.push(['Performance safety ceilings', 'node', ['benchmarks/run-release-benchmark.mjs']]);
  }
} else {
  steps.push(['Packed tarball contents', 'node', ['release/package-smoke.mjs', '--inspect-only']]);
}
steps.push(['Compatibility report against the previous release', 'node', ['release/compatibility-report.mjs', ...(writeCompatReport ? ['--sizes'] : ['--check'])]]);

const started = Date.now();
/** @type {{ name: string; status: string }[]} */
const completed = [];
for (const [name, command, commandArgs, directory = PACKAGE_ROOT] of steps) {
  console.log(`\n==> ${name}`);
  // pnpm runs through the pnpm that started this check, when it has a JavaScript entry, so a
  // pnpm.cmd shim on Windows is not needed; otherwise pnpm from PATH, as before.
  const [executable, executableArgs] = command === 'pnpm' ? pnpmCommand(commandArgs) : [command, commandArgs];
  const result = spawnSync(executable, executableArgs, {
    cwd: directory,
    stdio: 'inherit',
    env: { ...process.env, ASTRO_AEO_RELEASE_STEPS: JSON.stringify(completed) },
  });
  if (result.status !== 0) {
    console.error(`\nRelease check stopped at: ${name}`);
    process.exit(result.status ?? 1);
  }
  completed.push({ name, status: 'passed' });
}

console.log(`\nRelease check passed in ${Math.round((Date.now() - started) / 1000)} seconds.`);
