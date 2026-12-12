#!/usr/bin/env node
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { pnpmCommand } from '../ops/lib/commands.mjs';
import { isEntryPoint } from '../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';
import { SOURCES } from './sync-package-readme.mjs';

/** Repository files outside the package whose copies ship (`pnpm run readme:sync` writes them). */
const SYNCED_SOURCES = /** @type {string[]} */ (Object.values(SOURCES));

/** Manifest keys whose changes alone never ship: every other key, a new one included, counts. */
const MAINTENANCE_MANIFEST_KEYS = new Set(['version', 'devDependencies', 'scripts']);

/**
 * @typedef {{ status: number | null, stdout?: string, stderr?: string }} SpawnResult
 * @typedef {(args: string[], cwd: string) => SpawnResult} RunChangeset
 */

/** @type {RunChangeset} */
const pnpmChangeset = (args, cwd) => spawnSync(...pnpmCommand(['exec', 'changeset', ...args]), { cwd, encoding: 'utf8' });

if (isEntryPoint(import.meta.url)) {
  const sinceIndex = process.argv.indexOf('--since');
  const since = sinceIndex >= 0 ? process.argv[sinceIndex + 1] : 'origin/main';
  if (!since) throw new Error('--since requires a Git reference.');
  const result = await checkChangesets({ since });
  if (result.ok) {
    console.log(result.message);
    process.exit(0);
  }
  process.stderr.write(result.details);
  throw new Error(result.message);
}

/**
 * Checks that the changes since `since` are covered: by a changeset that releases the package
 * when a shipped file changed (an empty changeset covers only docs, tests and maintenance), by
 * any changeset otherwise, or by a release already versioned since `since`.
 *
 * @param {{ since: string, repoRoot?: string, packageRoot?: string, runChangeset?: RunChangeset }} options
 * @returns {Promise<{ ok: boolean, message: string, details: string }>}
 */
export async function checkChangesets({ since, repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT, runChangeset = pnpmChangeset }) {
  const currentPackage = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
  const outputDirectory = await mkdtemp(join(tmpdir(), 'astro-aeo-changeset-status-'));
  try {
    const planPath = join(outputDirectory, 'release-plan.json');
    const status = runChangeset(['status', `--since=${since}`, `--output=${planPath}`], repoRoot);
    const details = `${status.stdout ?? ''}${status.stderr ?? ''}`;
    const consumed = () => consumedRelease({ since, repoRoot, packageRoot, currentPackage });

    if (status.status === 0) {
      const plan = JSON.parse(await readFile(planPath, 'utf8'));
      const releasesPackage = plan.releases.some((/** @type {{ name: string, type: string }} */ release) => release.name === currentPackage.name && release.type !== 'none');
      const shipped = releasesPackage ? [] : shippedChanges({ since, repoRoot, packageRoot, currentPackage });
      if (shipped.length === 0) return { ok: true, message: `Changeset coverage is valid since ${since}.`, details };
      const version = await consumed();
      if (version) return { ok: true, message: consumedMessage(version, since), details };
      const listed = shipped.length > 5 ? `${shipped.slice(0, 5).join(', ')} and ${shipped.length - 5} more` : shipped.join(', ');
      const added = plan.changesets.length > 0 ? `the changesets added since then are empty (${plan.changesets.map((/** @type {{ id: string }} */ changeset) => `.changeset/${changeset.id}.md`).join(', ')})` : 'no changeset was added since then';
      return {
        ok: false,
        message: `Shipped files changed since ${since} (${listed}), but ${added}, so none releases ${currentPackage.name}. Run "pnpm changeset" and select ${currentPackage.name}: an empty changeset covers only docs, tests and maintenance.`,
        details,
      };
    }

    const pending = (await readdir(resolve(repoRoot, '.changeset'))).filter((name) => name.endsWith('.md') && name !== 'README.md');
    if (pending.length > 0) return { ok: false, message: 'Changeset validation failed with pending changeset files.', details };
    const version = await consumed();
    if (version) return { ok: true, message: consumedMessage(version, since), details };
    return { ok: false, message: `Published-package changes since ${since} require a pending changeset or an already-versioned release.`, details };
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
}

/**
 * Whether npm packs this package-relative path, by the manifest's `files` list: an entry names
 * a file or a folder (with everything below it), may use `*` and `**`, and a later `!` entry
 * takes back what it matches.
 *
 * @param {string} path Package-relative, with `/` separators.
 * @param {unknown} files The manifest's `files`.
 */
export function packedByFiles(path, files) {
  let packed = false;
  for (const entry of Array.isArray(files) ? files : []) {
    if (typeof entry !== 'string') continue;
    const negated = entry.startsWith('!');
    const pattern = (negated ? entry.slice(1) : entry).replace(/^\.\//, '').replace(/\/+$/, '');
    if (globPattern(pattern).test(path)) packed = !negated;
  }
  return packed;
}

/**
 * Whether a repository path ships: a file the package's `files` list packs, or a source of
 * one of its synced copies.
 *
 * @param {string} path Repository-relative, with `/` separators.
 * @param {{ packageDirectory: string, files: unknown }} options `packageDirectory` is `''` at the repository root.
 */
export function shipsFrom(path, { packageDirectory, files }) {
  if (SYNCED_SOURCES.includes(path)) return true;
  if (!packageDirectory) return packedByFiles(path, files);
  return path.startsWith(`${packageDirectory}/`) && packedByFiles(path.slice(packageDirectory.length + 1), files);
}

/**
 * Shipped files changed since where HEAD diverged from `since`, working tree included, as
 * Changesets itself compares them. The package's `package.json` is not packed by `files` but
 * counts when a top-level key outside `MAINTENANCE_MANIFEST_KEYS` differs from the base manifest.
 * @param {{ since: string, repoRoot: string, packageRoot: string, currentPackage: any }} options
 */
function shippedChanges({ since, repoRoot, packageRoot, currentPackage }) {
  const base = git(['merge-base', since, 'HEAD'], repoRoot, `Could not find where HEAD diverged from ${since}. Fetch the base branch before checking changesets.`).trim();
  const changed = git(['diff', '--name-only', '--no-relative', base], repoRoot, `Could not list the files changed since ${base}.`).split('\n').filter(Boolean);
  const packageDirectory = relative(repoRoot, packageRoot).split(sep).join('/');
  const files = currentPackage.files;
  const shipped = changed.filter((path) => shipsFrom(path, { packageDirectory, files }));
  const manifestPath = packageDirectory ? `${packageDirectory}/package.json` : 'package.json';
  if (changed.includes(manifestPath)) {
    const baseDirectory = basePackageDirectory({ since: base, repoRoot, packageRoot, name: currentPackage.name });
    const basePackage = JSON.parse(gitShow(`${base}:${baseDirectory}package.json`, repoRoot));
    const keys = shippedManifestKeys(basePackage, currentPackage);
    if (keys.length > 0) shipped.push(`${manifestPath} (${keys.join(', ')})`);
  }
  return shipped;
}

/**
 * The top-level manifest keys that differ between `base` and `current` (added, removed or
 * changed), leaving out `MAINTENANCE_MANIFEST_KEYS`.
 * @param {Record<string, unknown>} base
 * @param {Record<string, unknown>} current
 */
export function shippedManifestKeys(base, current) {
  const keys = new Set([...Object.keys(base), ...Object.keys(current)]);
  return [...keys].filter((key) => !MAINTENANCE_MANIFEST_KEYS.has(key) && !isDeepStrictEqual(base[key], current[key]));
}

/**
 * The version when the changesets were already consumed since `since`: a `package.json`
 * version above the base's and a `## <version>` changelog heading the base does not have.
 * @param {{ since: string, repoRoot: string, packageRoot: string, currentPackage: any }} options
 * @returns {Promise<string | null>}
 */
async function consumedRelease({ since, repoRoot, packageRoot, currentPackage }) {
  const currentChangelog = await readFile(resolve(packageRoot, 'CHANGELOG.md'), 'utf8');
  const baseDirectory = basePackageDirectory({ since, repoRoot, packageRoot, name: currentPackage.name });
  const basePackage = JSON.parse(gitShow(`${since}:${baseDirectory}package.json`, repoRoot));
  const baseChangelog = gitShow(`${since}:${baseDirectory}CHANGELOG.md`, repoRoot);
  const version = String(currentPackage.version);
  const releaseHeading = new RegExp(`^## ${escapeRegex(version)}\\s*$`, 'm');
  return compareVersions(version, String(basePackage.version)) > 0 && releaseHeading.test(currentChangelog) && !releaseHeading.test(baseChangelog) ? version : null;
}

/** @param {string} version @param {string} since */
function consumedMessage(version, since) {
  return `Changesets were already consumed into version ${version} and its changelog since ${since}.`;
}

/** @param {string} specifier @param {string} repoRoot */
function gitShow(specifier, repoRoot) {
  return git(['show', specifier], repoRoot, `Could not read ${specifier}. Fetch the base branch before checking changesets.`);
}

/** @param {string[]} args @param {string} cwd @param {string} failure */
function git(args, cwd, failure) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(failure);
  return result.stdout;
}

/**
 * The package's folder at the base reference, as a Git path prefix: where the working tree
 * has it, whatever the manifest there is named (so a renamed package reports `name` as a
 * changed key), or the repository root (`''`) for a base from before the package moved into
 * astro-aeo/, when the manifest there is the package's.
 * @param {{ since: string, repoRoot: string, packageRoot: string, name: string }} options
 */
function basePackageDirectory({ since, repoRoot, packageRoot, name }) {
  const current = relative(repoRoot, packageRoot).split(sep).join('/');
  const prefixes = current ? [`${current}/`, ''] : [''];
  for (const [index, prefix] of prefixes.entries()) {
    const result = spawnSync('git', ['show', `${since}:${prefix}package.json`], { cwd: repoRoot, encoding: 'utf8' });
    if (result.status === 0 && (index === 0 || JSON.parse(result.stdout).name === name)) return prefix;
  }
  throw new Error(`Could not find the ${name} package.json at ${since}. Fetch the base branch before checking changesets.`);
}

/** @param {string} pattern A `files` entry without `!` or `./`. */
function globPattern(pattern) {
  let source = '';
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    if (pattern.startsWith('**/', index)) {
      source += '(?:.*/)?';
      index += 2;
    } else if (pattern.startsWith('**', index)) {
      source += '.*';
      index += 1;
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}(?:/.*)?$`);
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
