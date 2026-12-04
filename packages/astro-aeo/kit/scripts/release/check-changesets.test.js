import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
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
const { shouldSkipPackage } = await import(
  pathToFileURL(cliRequire.resolve('@changesets/should-skip-package')).href
);
// `changeset status` drops ignored and (unless configured) private members before it asks
// for a changeset; the checks below apply the same filter with this repository's config.
const resolvedConfig = (await readConfig(REPO_ROOT)).config;

// The throwaway repository mirrors this one: a private workspace root whose
// pnpm-workspace.yaml lists the package folder and the private recipe projects. Changesets matches `changedFilePatterns`
// against paths relative to each member, so the package's folder name never appears in them.
const PACKAGE_DIR = relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/');
/** @param {string[]} paths Package-relative. */
const inPackage = (paths) => paths.map((path) => `${PACKAGE_DIR}/${path}`);

/** Every path is committed to a throwaway repository, then edited alone or in groups. */
const SHIPPED = inPackage([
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
]);
const COLOCATED_TESTS = inPackage([
  'src/config/config.test.js',
  'cli/audit.test.js',
  'components/index.test.ts',
]);
const UNSHIPPED = [
  ...inPackage([
    'kit/scripts/release/release-check.mjs',
    'test/fixtures/sites/demo/package.json',
    'test/adapters/helpers.js',
    'kit/benchmarks/run.mjs',
    'CHANGELOG.md',
    'src/README.md',
    'src/output/README.md',
    'src/shared/README.md',
  ]),
  // Repository files outside every member. The root README and LICENSE reach the
  // tarball only through the package's synced copies, which are shipped files above.
  'package.json',
  'README.md',
  'LICENSE',
  'CHANGELOG.md',
  'AGENTS.md',
  'docs/rules.md',
  '.github/workflows/W1-Test.yml',
  'kit/config/tsconfig.base.json',
  // A recipe is a private workspace member: Changesets never versions it.
  'recipes/blog/package.json',
  'recipes/blog/src/pages/index.astro',
];

// The starter is a second published member. The same patterns apply to it, relative to its
// own folder: its code, manifest, README and LICENSE count; its tests and changelog do not.
const STARTER_DIR = 'packages/create-astro-aeo';
const STARTER_SHIPPED = [
  `${STARTER_DIR}/package.json`,
  `${STARTER_DIR}/README.md`,
  `${STARTER_DIR}/LICENSE`,
  `${STARTER_DIR}/src/cli.js`,
  `${STARTER_DIR}/src/templates.js`,
];
const STARTER_UNSHIPPED = [
  `${STARTER_DIR}/src/cli.test.js`,
  `${STARTER_DIR}/src/tsconfig.json`,
  `${STARTER_DIR}/CHANGELOG.md`,
];

/**
 * File contents in the throwaway repository: valid manifests, plain text otherwise.
 *
 * @param {string} path
 * @param {boolean} edited
 */
function contents(path, edited) {
  if (path === `${PACKAGE_DIR}/package.json`) {
    return `{"name":"fixture","version":"${edited ? '1.0.1' : '1.0.0'}"}\n`;
  }
  if (path === `${STARTER_DIR}/package.json`) {
    return `{"name":"create-astro-aeo","version":"${edited ? '1.0.1' : '1.0.0'}"}\n`;
  }
  if (path === 'recipes/blog/package.json') {
    return `{"name":"recipe","version":"0.0.0","private":true,"description":"${edited ? 'edited' : 'base'}"}\n`;
  }
  if (path === 'package.json') {
    return `{"name":"workspace","private":true,"description":"${edited ? 'edited' : 'base'}"}\n`;
  }
  return edited ? 'edited\n' : 'base\n';
}

let repo = '';

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'astro-aeo-changesets-'));
  for (const path of [
    ...SHIPPED,
    ...COLOCATED_TESTS,
    ...UNSHIPPED,
    ...STARTER_SHIPPED,
    ...STARTER_UNSHIPPED,
  ]) {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    await writeFile(join(repo, path), contents(path, false));
  }
  await writeFile(
    join(repo, 'pnpm-workspace.yaml'),
    `packages:\n  - '${PACKAGE_DIR}'\n  - '${STARTER_DIR}'\n  - 'recipes/*'\n`,
  );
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

  // A recipe's src/ matches the same patterns as the package's; only its `private` flag
  // and `privatePackages.version: false` keep it from requiring a changeset.
  test('skip private workspace members such as recipes', async () => {
    expect(resolvedConfig.privatePackages).toEqual({ version: false, tag: false });
    expect(await changedWith(['recipes/blog/src/pages/index.astro'])).toBe(false);
  });

  test("count a change to the starter's code, manifest, README or LICENSE", async () => {
    expect(await changedEach(STARTER_SHIPPED)).toEqual(
      Object.fromEntries(STARTER_SHIPPED.map((path) => [path, true])),
    );
  });

  test("ignore the starter's tests, tsconfig and changelog", async () => {
    expect(await changedEach(STARTER_UNSHIPPED)).toEqual(
      Object.fromEntries(STARTER_UNSHIPPED.map((path) => [path, false])),
    );
  });

  // The starter's templates are generated from recipes/ at pack time and never committed, so
  // no pattern sees a recipe change: one that should reach starter users needs a changeset
  // written by hand (releasing.md says so).
  test('version both packages together as one fixed group', () => {
    expect(writtenConfig.fixed).toEqual([['astro-aeo', 'create-astro-aeo']]);
    expect(resolvedConfig.fixed).toEqual([['astro-aeo', 'create-astro-aeo']]);
  });

  test('a shipped file still counts when it changes alongside unshipped ones', async () => {
    expect(await changedWith([...COLOCATED_TESTS, ...UNSHIPPED])).toBe(false);
    expect(
      await changedWith([...COLOCATED_TESTS, ...UNSHIPPED, ...inPackage(['src/index.js'])]),
    ).toBe(true);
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
  for (const path of paths) await writeFile(join(repo, path), contents(path, true));
  try {
    const packages = await getChangedPackagesSinceRef({
      cwd: repo,
      ref: 'HEAD',
      changedFilePatterns: writtenConfig.changedFilePatterns,
    });
    return (
      packages.filter(
        (/** @type {any} */ pkg) =>
          !shouldSkipPackage(pkg, {
            ignore: resolvedConfig.ignore,
            allowPrivatePackages: resolvedConfig.privatePackages.version,
          }),
      ).length > 0
    );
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
