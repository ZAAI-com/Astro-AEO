import { execFileSync, spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PACKAGE_ROOT, REPO_ROOT } from '../testing/paths.js';
import { checkChangesets, shippedManifestKeys, shipsFrom } from './check-changesets.mjs';

const packageJson = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
const writtenConfig = JSON.parse(await readFile(resolve(REPO_ROOT, '.changeset', 'config.json'), 'utf8'));

// @changesets/git and @changesets/config are dependencies of the CLI, not of this
// package, so pnpm's strict layout only lets them resolve from the CLI's own folder.
const cliRequire = createRequire(createRequire(import.meta.url).resolve('@changesets/cli/package.json'));
const { getChangedPackagesSinceRef } = await import(pathToFileURL(cliRequire.resolve('@changesets/git')).href);
const { readConfig } = await import(pathToFileURL(cliRequire.resolve('@changesets/config')).href);
const { shouldSkipPackage } = await import(pathToFileURL(cliRequire.resolve('@changesets/should-skip-package')).href);
// `changeset status` drops ignored and (unless configured) private members before it asks
// for a changeset; the checks below apply the same filter with this repository's config.
const resolvedConfig = (await readConfig(REPO_ROOT)).config;

// The throwaway repository mirrors this one: a private workspace root whose
// pnpm-workspace.yaml lists the package folder, the private starter tool and the private example projects. Changesets matches `changedFilePatterns`
// against paths relative to each member, so the package's folder name never appears in them.
const PACKAGE_DIR = relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/');
/** @param {string[]} paths Package-relative. */
const inPackage = (paths) => paths.map((path) => `${PACKAGE_DIR}/${path}`);

/** Every path is committed to a throwaway repository, then edited alone or in groups. */
const SHIPPED = inPackage(['package.json', 'README.md', 'LICENSE', 'src/entries/index.js', 'src/request/edge/runtime/handler.js', 'src/entries/components.js', 'src/commands/audit/cli/audit.js', 'src/commands/cli/astro-aeo.js', 'src/content/corpus/README.md', 'schema/astro-aeo.schema.json']);
const COLOCATED_TESTS = inPackage(['src/engine/config/config.test.js', 'cli/audit.test.js', 'components/index.test.ts']);
const UNSHIPPED = [
  ...inPackage(['release/release-check.mjs', 'fixtures/sites/demo/package.json', 'testing/adapter-helpers.js', 'benchmarks/run.mjs', 'release/evidence/2.0.1-semantic-validation.md', 'docs/migrating.md', 'CHANGELOG.md', 'src/README.md', 'src/base/output/README.md', 'src/base/shared/README.md']),
  // Repository files outside every member. The root README.md and LICENSE reach the
  // tarball only through the package's synced copies, which are shipped files above.
  'package.json',
  'README.md',
  'LICENSE',
  '.claude/CLAUDE.md',
  'docs/rules.md',
  '.github/workflows/W1-Test.yml',
  'kit/config/tsconfig.base.json',
  // An example is a private workspace member: Changesets never versions it.
  'examples/blog/package.json',
  'examples/blog/src/pages/index.astro',
];

// The starter is a private repository tool, like the examples: Changesets never versions it,
// so no change to it, code, manifest or README alike, needs a changeset.
const STARTER_DIR = 'bundles/create-astro-aeo';
const STARTER = [`${STARTER_DIR}/package.json`, `${STARTER_DIR}/README.md`, `${STARTER_DIR}/src/cli.js`, `${STARTER_DIR}/src/templates.js`, `${STARTER_DIR}/src/cli.test.js`];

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
    return `{"name":"create-astro-aeo","version":"0.0.0","private":true,"description":"${edited ? 'edited' : 'base'}"}\n`;
  }
  if (path === 'examples/blog/package.json') {
    return `{"name":"example","version":"0.0.0","private":true,"description":"${edited ? 'edited' : 'base'}"}\n`;
  }
  if (path === 'package.json') {
    return `{"name":"workspace","private":true,"description":"${edited ? 'edited' : 'base'}"}\n`;
  }
  return edited ? 'edited\n' : 'base\n';
}

let repo = '';

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'astro-aeo-changesets-'));
  for (const path of [...SHIPPED, ...COLOCATED_TESTS, ...UNSHIPPED, ...STARTER]) {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    await writeFile(join(repo, path), contents(path, false));
  }
  await writeFile(join(repo, 'pnpm-workspace.yaml'), `packages:\n  - '${PACKAGE_DIR}'\n  - '${STARTER_DIR}'\n  - 'examples/*'\n`);
  git('init', '--quiet');
  git('add', '--all');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '--no-verify', '-m', 'base');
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
    const firstNegation = declared.findIndex((/** @type {string} */ entry) => entry.startsWith('!'));
    expect(declared.slice(firstNegation).every((/** @type {string} */ entry) => entry.startsWith('!'))).toBe(true);
  });

  test('validate with the installed Changesets config loader', async () => {
    const result = await readConfig(REPO_ROOT);
    expect(result.errors).toBeUndefined();
    expect(result.config.changedFilePatterns).toEqual(writtenConfig.changedFilePatterns);
    expect(result.config.format).toBe(false);
  });

  test('count a change to any shipped file', async () => {
    expect(await changedEach(SHIPPED)).toEqual(Object.fromEntries(SHIPPED.map((path) => [path, true])));
  });

  test('ignore colocated tests inside shipped folders', async () => {
    expect(await changedEach(COLOCATED_TESTS)).toEqual(Object.fromEntries(COLOCATED_TESTS.map((path) => [path, false])));
  });

  test('ignore docs, scripts, fixtures, workflows and other repository files', async () => {
    expect(await changedEach(UNSHIPPED)).toEqual(Object.fromEntries(UNSHIPPED.map((path) => [path, false])));
  });

  // An example's src/ matches the same patterns as the package's; only its `private` flag
  // and `privatePackages.version: false` keep it from requiring a changeset.
  test('skip private workspace members such as examples', async () => {
    expect(resolvedConfig.privatePackages).toEqual({ version: false, tag: false });
    expect(await changedWith(['examples/blog/src/pages/index.astro'])).toBe(false);
  });

  // The starter's src/ and README.md match the same patterns as the package's; only its
  // `private` flag keeps a change to it from requiring a changeset.
  test('skip the private starter tool, whatever file of it changes', async () => {
    const starter = JSON.parse(await readFile(resolve(REPO_ROOT, STARTER_DIR, 'package.json'), 'utf8'));
    expect(starter.private).toBe(true);
    expect(writtenConfig.fixed).toEqual([]);
    expect(await changedEach(STARTER)).toEqual(Object.fromEntries(STARTER.map((path) => [path, false])));
    expect(await changedWith(STARTER)).toBe(false);
  });

  test('a shipped file still counts when it changes alongside unshipped ones', async () => {
    expect(await changedWith([...COLOCATED_TESTS, ...UNSHIPPED])).toBe(false);
    expect(await changedWith([...COLOCATED_TESTS, ...UNSHIPPED, ...inPackage(['src/entries/index.js'])])).toBe(true);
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

describe('shipped files', () => {
  const options = { packageDirectory: PACKAGE_DIR, files: packageJson.files };

  test('are the files package.json packs and the sources of its synced copies', () => {
    const packed = SHIPPED.filter((path) => path !== `${PACKAGE_DIR}/package.json`);
    expect(packed.filter((path) => !shipsFrom(path, options))).toEqual([]);
    expect(['README.md', 'LICENSE'].every((path) => shipsFrom(path, options))).toBe(true);
  });

  test('exclude colocated tests, maintainer notes, tooling and other repository files', () => {
    const others = [...COLOCATED_TESTS, ...UNSHIPPED.filter((path) => path !== 'README.md' && path !== 'LICENSE'), ...STARTER, `${PACKAGE_DIR}/src/tsconfig.json`];
    expect(others.filter((path) => shipsFrom(path, options))).toEqual([]);
  });

  // `files` does not pack the manifest, so check-changesets compares it with the base instead.
  test('count a manifest key unless it is version, devDependencies or scripts', () => {
    const base = { name: 'astro-aeo', version: '1.0.0', dependencies: { yaml: '^2.0.0' }, scripts: { test: 'vitest' } };
    expect(shippedManifestKeys(base, { ...base, version: '1.0.1', scripts: {}, devDependencies: { vitest: '^4.0.0' } })).toEqual([]);
    expect(shippedManifestKeys(base, { ...base, dependencies: { yaml: '^2.1.0' } })).toEqual(['dependencies']);
    expect(shippedManifestKeys(base, { ...base, sideEffects: false })).toEqual(['sideEffects']);
    const { dependencies, ...withoutDependencies } = base;
    expect(shippedManifestKeys(base, withoutDependencies)).toEqual(['dependencies']);
  });
});

describe('check-changesets', () => {
  // The CLI runs from its own install, so the throwaway repository needs no node_modules.
  const cliManifest = createRequire(import.meta.url).resolve('@changesets/cli/package.json');
  /** @type {string} */
  let cliBin;
  beforeAll(async () => {
    cliBin = resolve(dirname(cliManifest), JSON.parse(await readFile(cliManifest, 'utf8')).bin.changeset);
  });
  /** @type {import('./check-changesets.mjs').RunChangeset} */
  const runChangeset = (args, cwd) => spawnSync(process.execPath, [cliBin, ...args], { cwd, encoding: 'utf8' });
  const PATCH = '---\n"astro-aeo": patch\n---\n\nFix a thing.\n';
  const EMPTY = '---\n---\n\nDocs only.\n';

  /**
   * A throwaway repository shaped like this one, committed at version 1.0.0, then edited in
   * the working tree. New files are staged so Changesets sees them in `git diff`.
   * @param {Record<string, string>} edits Repository-relative path to new contents.
   */
  async function check(edits) {
    const root = await mkdtemp(join(tmpdir(), 'astro-aeo-check-changesets-'));
    try {
      const base = {
        'package.json': '{"name":"workspace","private":true}\n',
        'pnpm-workspace.yaml': `packages:\n  - '${PACKAGE_DIR}'\n`,
        '.changeset/config.json': `${JSON.stringify(writtenConfig, null, 2)}\n`,
        '.changeset/README.md': 'Changesets\n',
        'README.md': 'base\n',
        LICENSE: 'base\n',
        [`${PACKAGE_DIR}/package.json`]: `${JSON.stringify({ name: 'astro-aeo', version: '1.0.0', files: packageJson.files })}\n`,
        [`${PACKAGE_DIR}/CHANGELOG.md`]: '# astro-aeo\n\n## 1.0.0\n\nFirst.\n',
        [`${PACKAGE_DIR}/README.md`]: 'base\n',
        [`${PACKAGE_DIR}/src/entries/index.js`]: 'base\n',
        [`${PACKAGE_DIR}/src/engine/config/config.test.js`]: 'base\n',
      };
      for (const [path, text] of Object.entries(base)) await put(root, path, text);
      gitIn(root, 'init', '--quiet');
      gitIn(root, 'add', '--all');
      gitIn(root, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '--no-verify', '-m', 'base');
      for (const [path, text] of Object.entries(edits)) await put(root, path, text);
      gitIn(root, 'add', '--all');
      return await checkChangesets({ since: 'HEAD', repoRoot: root, packageRoot: join(root, PACKAGE_DIR), runChangeset });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  test('fails when a shipped file changed and only an empty changeset was added', async () => {
    const result = await check({ [`${PACKAGE_DIR}/src/entries/index.js`]: 'edited\n', '.changeset/docs.md': EMPTY });
    expect(result.ok).toBe(false);
    expect(result.message).toBe(
      `Shipped files changed since HEAD (${PACKAGE_DIR}/src/entries/index.js), but the changesets added since then are empty (.changeset/docs.md), so none releases astro-aeo. Run "pnpm changeset" and select astro-aeo: an empty changeset covers only docs, tests and maintenance.`,
    );
  });

  test('fails when only the root README.md changed, whose synced copy ships, without a changeset', async () => {
    const result = await check({ 'README.md': 'edited\n' });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Shipped files changed since HEAD (README.md), but no changeset was added since then, so none releases astro-aeo.');
  });

  test('passes when a shipped file changed and a changeset releases astro-aeo', async () => {
    const result = await check({ [`${PACKAGE_DIR}/src/entries/index.js`]: 'edited\n', '.changeset/docs.md': EMPTY, '.changeset/fix.md': PATCH });
    expect(result).toMatchObject({ ok: true, message: 'Changeset coverage is valid since HEAD.' });
  });

  test('passes when only a test changed and an empty changeset was added', async () => {
    const result = await check({ [`${PACKAGE_DIR}/src/engine/config/config.test.js`]: 'edited\n', '.changeset/tests.md': EMPTY });
    expect(result).toMatchObject({ ok: true, message: 'Changeset coverage is valid since HEAD.' });
  });

  /** @param {Record<string, unknown>} fields The manifest's fields beside the base ones. */
  const manifest = (fields) => `${JSON.stringify({ name: 'astro-aeo', version: '1.0.0', files: packageJson.files, ...fields })}\n`;

  test('fails when a dependency changed and only an empty changeset was added', async () => {
    const result = await check({ [`${PACKAGE_DIR}/package.json`]: manifest({ dependencies: { yaml: '^2.8.0' } }), '.changeset/docs.md': EMPTY });
    expect(result.ok).toBe(false);
    expect(result.message).toContain(`Shipped files changed since HEAD (${PACKAGE_DIR}/package.json (dependencies)), but the changesets added since then are empty (.changeset/docs.md)`);
  });

  test('passes when only the manifest version changed and an empty changeset was added', async () => {
    const result = await check({ [`${PACKAGE_DIR}/package.json`]: manifest({ version: '1.0.1' }), '.changeset/docs.md': EMPTY });
    expect(result).toMatchObject({ ok: true, message: 'Changeset coverage is valid since HEAD.' });
  });

  // The base manifest is found by its place, not by the current name, so a rename is reported.
  test('fails when the package name changed and only an empty changeset was added', async () => {
    const result = await check({ [`${PACKAGE_DIR}/package.json`]: manifest({ name: 'astro-aeo-renamed' }), '.changeset/docs.md': EMPTY });
    expect(result.ok).toBe(false);
    expect(result.message).toContain(`Shipped files changed since HEAD (${PACKAGE_DIR}/package.json (name)), but the changesets added since then are empty (.changeset/docs.md), so none releases astro-aeo-renamed.`);
  });

  test('passes when only manifest scripts and devDependencies changed and an empty changeset was added', async () => {
    const result = await check({ [`${PACKAGE_DIR}/package.json`]: manifest({ scripts: { test: 'vitest' }, devDependencies: { vitest: '^4.0.0' } }), '.changeset/tooling.md': EMPTY });
    expect(result).toMatchObject({ ok: true, message: 'Changeset coverage is valid since HEAD.' });
  });

  test('still fails when a shipped file changed without any changeset', async () => {
    const result = await check({ [`${PACKAGE_DIR}/src/entries/index.js`]: 'edited\n' });
    expect(result).toMatchObject({ ok: false, message: 'Published-package changes since HEAD require a pending changeset or an already-versioned release.' });
  });

  test('still passes when the changesets were already consumed into a new version and its changelog', async () => {
    const result = await check({
      [`${PACKAGE_DIR}/src/entries/index.js`]: 'edited\n',
      [`${PACKAGE_DIR}/package.json`]: `${JSON.stringify({ name: 'astro-aeo', version: '1.0.1', files: packageJson.files })}\n`,
      [`${PACKAGE_DIR}/CHANGELOG.md`]: '# astro-aeo\n\n## 1.0.1\n\n### Patch Changes\n\n- Fix a thing.\n\n## 1.0.0\n\nFirst.\n',
    });
    expect(result).toMatchObject({ ok: true, message: 'Changesets were already consumed into version 1.0.1 and its changelog since HEAD.' });
  });
});

/** @param {string} root @param {string} path @param {string} text */
async function put(root, path, text) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}

/** @param {string} cwd @param {...string} args */
function gitIn(cwd, ...args) {
  execFileSync('git', args, {
    cwd,
    stdio: 'pipe',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
}
