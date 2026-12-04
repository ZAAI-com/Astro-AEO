#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';

const sinceIndex = process.argv.indexOf('--since');
const since = sinceIndex >= 0 ? process.argv[sinceIndex + 1] : 'origin/main';
if (!since) throw new Error('--since requires a Git reference.');

const status = spawnSync('pnpm', ['exec', 'changeset', 'status', `--since=${since}`], {
  cwd: REPO_ROOT,
  encoding: 'utf8',
});
if (status.status === 0) {
  console.log(`Changeset coverage is valid since ${since}.`);
  process.exit(0);
}

const pending = (await readdir(resolve(REPO_ROOT, '.changeset'))).filter(
  (name) => name.endsWith('.md') && name !== 'README.md',
);
if (pending.length > 0) {
  process.stderr.write(status.stdout);
  process.stderr.write(status.stderr);
  throw new Error('Changeset validation failed with pending changeset files.');
}

const currentPackage = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
const currentChangelog = await readFile(resolve(PACKAGE_ROOT, 'CHANGELOG.md'), 'utf8');
const baseDirectory = basePackageDirectory();
const basePackage = JSON.parse(gitShow(`${since}:${baseDirectory}package.json`));
const baseChangelog = gitShow(`${since}:${baseDirectory}CHANGELOG.md`);
const version = String(currentPackage.version);
const releaseHeading = new RegExp(`^## ${escapeRegex(version)}\\s*$`, 'm');

if (
  compareVersions(version, String(basePackage.version)) > 0 &&
  releaseHeading.test(currentChangelog) &&
  !releaseHeading.test(baseChangelog)
) {
  console.log(
    `Changesets were already consumed into version ${version} and its changelog since ${since}.`,
  );
  process.exit(0);
}

process.stderr.write(status.stdout);
process.stderr.write(status.stderr);
throw new Error(
  `Published-package changes since ${since} require a pending changeset or an already-versioned release.`,
);

function gitShow(specifier) {
  const result = spawnSync('git', ['show', specifier], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(
      `Could not read ${specifier}. Fetch the base branch before checking changesets.`,
    );
  }
  return result.stdout;
}

/**
 * The package's folder at the base reference, as a Git path prefix: where the working tree
 * has it, or the repository root (`''`) for a base from before the package moved into
 * packages/astro-aeo/.
 */
function basePackageDirectory() {
  const current = relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/');
  for (const prefix of current ? [`${current}/`, ''] : ['']) {
    const result = spawnSync('git', ['show', `${since}:${prefix}package.json`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    if (result.status === 0 && JSON.parse(result.stdout).name === currentPackage.name)
      return prefix;
  }
  throw new Error(
    `Could not find the ${currentPackage.name} package.json at ${since}. Fetch the base branch before checking changesets.`,
  );
}

function compareVersions(left, right) {
  const parse = (value) => value.split('-')[0].split('.').map(Number);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index++) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) - (b[index] ?? 0);
  }
  return 0;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
