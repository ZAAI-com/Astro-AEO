import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PACKAGE_ROOT, REPO_ROOT } from '../../../test/setup/paths.js';

const packageJson = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
const writtenConfig = JSON.parse(
  await readFile(resolve(REPO_ROOT, '.changeset', 'config.json'), 'utf8'),
);

// @changesets/git and @changesets/config are dependencies of the CLI, not of this
// package, so pnpm's strict layout only lets them resolve from the CLI's own folder.
const cliRequire = createRequire(
  createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
);
const { getChangedPackagesSinceRef } = await import(
  pathToFileURL(cliRequire.resolve('@changesets/git')).href
);
const { readConfig } = await import(pathToFileURL(cliRequire.resolve('@changesets/config')).href);

/** Every path is committed to a throwaway repository, then edited alone or in groups. */
const SHIPPED = [
  'package.json',
  'README.md',
  'LICENSE',
  'src/index.js',
  'src/edge/runtime/handler.js',
  'src/components.js',
  'src/audit/cli/audit.js',
  'src/cli/astro-aeo.js',
  'src/corpus/README.md',
  'schema/astro-aeo.schema.json',
];
const COLOCATED_TESTS = [
  'src/config/config.test.js',
  'cli/audit.test.js',
  'components/index.test.ts',
];
const UNSHIPPED = [
  'docs/rules.md',
  'kit/scripts/release/release-check.mjs',
  'test/fixtures/sites/demo/package.json',
  '.github/workflows/W1-Test.yml',
  'test/adapters/helpers.js',
  'kit/benchmarks/run.mjs',
  'AGENTS.md',
  'CHANGELOG.md',
  'src/README.md',
  'src/output/README.md',
  'src/shared/README.md',
];

let repo = '';

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'astro-aeo-changesets-'));
  for (const path of [...SHIPPED, ...COLOCATED_TESTS, ...UNSHIPPED]) {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    await writeFile(
      join(repo, path),
      path === 'package.json' ? '{"name":"fixture","version":"1.0.0"}\n' : 'base\n',
    );
  }
  git('init', '--quiet');
  git('add', '--all');
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--quiet',
    '--no-verify',
    '-m',
    'base',
  );
});

afterAll(async () => {
  if (repo) await rm(repo, { recursive: true, force: true });
});

describe('changeset changedFilePatterns', () => {
  test('declare exactly the files package.json publishes', () => {
    // `files` anchors its root files with "./" (see package-smoke.test.js); Changesets
    // patterns are already relative to the package root.
    const expected = packageJson.files.map((/** @type {string} */ raw) => {
      const entry = raw.replace(/^\.\//, '');
      if (entry.startsWith('!')) return entry;
      return statSync(resolve(PACKAGE_ROOT, entry)).isDirectory() ? `${entry}/**` : entry;
    });
    /** @param {string[]} list */
    const split = (list) => ({
      positives: list.filter((entry) => !entry.startsWith('!')).sort(),
      negations: list.filter((entry) => entry.startsWith('!')).sort(),
    });
    const declared = writtenConfig.changedFilePatterns;
    expect(split(declared)).toEqual(split([...expected, 'package.json']));
    // Changesets applies patterns in order, so a negation only undoes positives before it.
    const firstNegation = declared.findIndex((/** @type {string} */ entry) =>
      entry.startsWith('!'),
    );
    expect(
      declared.slice(firstNegation).every((/** @type {string} */ entry) => entry.startsWith('!')),
    ).toBe(true);
  });

  test('validate with the installed Changesets config loader', async () => {
    const result = await readConfig(REPO_ROOT);
    expect(result.errors).toBeUndefined();
    expect(result.config.changedFilePatterns).toEqual(writtenConfig.changedFilePatterns);
    expect(result.config.format).toBe(false);
  });

  test('count a change to any shipped file', async () => {
    expect(await changedEach(SHIPPED)).toEqual(
      Object.fromEntries(SHIPPED.map((path) => [path, true])),
    );
  });

  test('ignore colocated tests inside shipped folders', async () => {
    expect(await changedEach(COLOCATED_TESTS)).toEqual(
      Object.fromEntries(COLOCATED_TESTS.map((path) => [path, false])),
    );
  });

  test('ignore docs, scripts, fixtures, workflows and other repository files', async () => {
    expect(await changedEach(UNSHIPPED)).toEqual(
      Object.fromEntries(UNSHIPPED.map((path) => [path, false])),
    );
  });

  test('a shipped file still counts when it changes alongside unshipped ones', async () => {
    expect(await changedWith([...COLOCATED_TESTS, ...UNSHIPPED])).toBe(false);
    expect(await changedWith([...COLOCATED_TESTS, ...UNSHIPPED, 'src/index.js'])).toBe(true);
  });
});

/**
 * Checks each path on its own.
 * @param {string[]} paths
 */
async function changedEach(paths) {
  /** @type {Record<string, boolean>} */
  const results = {};
  for (const path of paths) results[path] = await changedWith([path]);
  return results;
}

/**
 * Edits the given tracked files in the working tree, asks Changesets which packages
 * changed since HEAD, then restores the files.
 * @param {string[]} paths
 */
async function changedWith(paths) {
  for (const path of paths)
    await writeFile(
      join(repo, path),
      path === 'package.json' ? '{"name":"fixture","version":"1.0.1"}\n' : 'edited\n',
    );
  try {
    const packages = await getChangedPackagesSinceRef({
      cwd: repo,
      ref: 'HEAD',
      changedFilePatterns: writtenConfig.changedFilePatterns,
    });
    return packages.length > 0;
  } finally {
    git('checkout', '--quiet', '--', '.');
  }
}

/** @param {...string} args */
function git(...args) {
  execFileSync('git', args, {
    cwd: repo,
    stdio: 'pipe',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
}
