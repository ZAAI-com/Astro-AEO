#!/usr/bin/env node
// @ts-check
// Proves that every example builds against this working tree, not a registry copy.
//
// Examples declare a plain semver range for astro-aeo (for example "^2.0.0") so a user can
// copy an example folder out of the repository and install it from npm. Inside the workspace,
// pnpm links that range to astro-aeo only while the range includes the package's
// version (linkWorkspacePackages). Once a release moves the version outside the range, pnpm
// would quietly download the published package instead, and `test:examples` would test the
// last release rather than the code under review. This check fails first. An example is a folder
// under examples/ whose package.json git tracks and the checkout has (the starter's rule, so a
// stray `node_modules` or `dist` left by a branch without that example is not one). For each
// example it requires:
// - a package.json whose astro-aeo dependency is a plain range, never `workspace:` or a path;
// - an importer in pnpm-lock.yaml, so the folder is a workspace member;
// - that importer resolving astro-aeo to a link to the package folder;
// - node_modules/astro-aeo in the example being the package folder itself (after install).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseAllDocuments } from 'yaml';
import { isEntryPoint } from '../../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../../ops/lib/paths.mjs';

/**
 * @typedef {object} ExampleFacts
 * @property {string} path Repository-relative folder, for example `examples/blog`.
 * @property {any} manifest Parsed package.json, or `null` when the folder has none.
 * @property {string | null} installed Real path of the example's `node_modules/<name>`,
 *   or `null` when it is not installed.
 */

/**
 * Checks the examples against the lockfile and the installed links. Pure: every input is given.
 *
 * @param {{
 *   examples: ExampleFacts[],
 *   importers: Record<string, any>,
 *   packageName: string,
 *   packagePath: string,
 *   packageRoot: string,
 * }} input `importers` is the `importers` map of pnpm-lock.yaml; `packagePath` is the
 *   package folder relative to the repository root; `packageRoot` is its absolute real path.
 * @returns {string[]} One message per problem; empty when every example links the working tree.
 */
export function checkExampleLinks({ examples, importers, packageName, packagePath, packageRoot }) {
  /** @type {string[]} */
  const errors = [];
  if (examples.length === 0) errors.push('no example folders found under examples/');
  for (const { path, manifest, installed } of examples) {
    if (!manifest) {
      errors.push(`${path} has no package.json, so it cannot be a workspace member`);
      continue;
    }
    const range = manifest.dependencies?.[packageName] ?? manifest.devDependencies?.[packageName];
    if (typeof range !== 'string') {
      errors.push(`${path} does not depend on ${packageName}`);
      continue;
    }
    // A protocol (`workspace:`, `link:`, `file:`, `npm:`, `git+https:`) or a path never is.
    if (/[:/]/.test(range) || range.startsWith('.')) {
      errors.push(`${path} declares ${packageName} as "${range}"; keep a plain semver range so a copied example installs from npm`);
      continue;
    }
    const importer = importers[path];
    if (!importer) {
      errors.push(`${path} is not a workspace member (pnpm-lock.yaml has no importer for it); list it in pnpm-workspace.yaml and run pnpm install`);
      continue;
    }
    const expected = `link:${relative(path, packagePath).split(sep).join('/')}`;
    const locked = importer.dependencies?.[packageName]?.version ?? importer.devDependencies?.[packageName]?.version;
    if (locked !== expected) {
      errors.push(`${path} resolves ${packageName}@${range} to ${locked ?? 'nothing'} in pnpm-lock.yaml, not the working tree (${expected}); does the range include the package's version?`);
      continue;
    }
    if (installed !== packageRoot) {
      errors.push(`${path}/node_modules/${packageName} is ${installed ?? 'not installed'}, not ${packagePath}; run pnpm install`);
    }
  }
  return errors;
}

/**
 * The facts `checkExampleLinks` needs, read from this repository.
 *
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 */
export function readRepositoryFacts(repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  // pnpm 12 writes the pinned package manager as a document of its own before the
  // dependency graph, so the graph is the last document of the file. parseAllDocuments
  // collects syntax errors instead of throwing them, so a broken lockfile is refused here.
  const documents = parseAllDocuments(readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8'));
  const broken = documents.find((document) => document.errors.length > 0);
  if (broken) throw broken.errors[0];
  const lockfile = documents.at(-1)?.toJS();
  const examplesRoot = join(repoRoot, 'examples');
  /** @type {ExampleFacts[]} */
  const examples = trackedExampleNames(repoRoot).map((name) => {
    const folder = join(examplesRoot, name);
    const manifestFile = join(folder, 'package.json');
    const link = join(folder, 'node_modules', pkg.name);
    return {
      path: `examples/${name}`,
      manifest: existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null,
      installed: existsSync(link) ? realpathSync(link) : null,
    };
  });
  return {
    examples,
    importers: lockfile?.importers ?? {},
    packageName: String(pkg.name),
    packagePath: relative(repoRoot, packageRoot).split(sep).join('/'),
    packageRoot: realpathSync(packageRoot),
  };
}

/**
 * The examples' folder names, sorted: the folders of `examples/` whose `package.json` git tracks
 * and the checkout has, as `trackedExampleFolders` in the starter's `templates.js` decides. A
 * folder git does not track (the ignored `node_modules`, `dist` and `.astro` a removed example
 * leaves behind) is not an example, and neither is one deleted from disk but not yet from git.
 *
 * @param {string} repoRoot
 * @returns {string[]}
 */
function trackedExampleNames(repoRoot) {
  const listed = spawnSync('git', ['ls-files', '-z', '--', 'examples'], { cwd: repoRoot, encoding: 'utf8' });
  if (listed.error || listed.status !== 0) throw new Error(`git ls-files failed in ${repoRoot}: ${listed.error?.message ?? listed.stderr.trim()}`);
  const names = listed.stdout
    .split('\0')
    .filter((path) => /^examples\/[^/]+\/package\.json$/.test(path))
    .map((path) => path.split('/')[1])
    .filter((name) => existsSync(join(repoRoot, 'examples', name, 'package.json')));
  // A file in conflict is listed once per merge stage.
  return [...new Set(names)].sort();
}

if (isEntryPoint(import.meta.url)) {
  const facts = readRepositoryFacts();
  const errors = checkExampleLinks(facts);
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log(`${facts.examples.length} examples are workspace members and link ${facts.packageName} from ${facts.packagePath}/.`);
}
