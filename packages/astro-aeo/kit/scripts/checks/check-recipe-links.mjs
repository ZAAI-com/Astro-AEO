#!/usr/bin/env node
// @ts-check
// Proves that every recipe builds against this working tree, not a registry copy.
//
// Recipes declare a plain semver range for astro-aeo (for example "^2.0.0") so a user can
// copy a recipe folder out of the repository and install it from npm. Inside the workspace,
// pnpm links that range to packages/astro-aeo only while the range includes the package's
// version (linkWorkspacePackages). Once a release moves the version outside the range, pnpm
// would quietly download the published package instead, and `test:recipes` would test the
// last release rather than the code under review. This check fails first. For each folder
// under recipes/ it requires:
// - a package.json whose astro-aeo dependency is a plain range, never `workspace:` or a path;
// - an importer in pnpm-lock.yaml, so the folder is a workspace member;
// - that importer resolving astro-aeo to a link to the package folder;
// - node_modules/astro-aeo in the recipe being the package folder itself (after install).
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parse } from 'yaml';
import { isEntryPoint } from '../lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';

/**
 * @typedef {object} RecipeFacts
 * @property {string} path Repository-relative folder, for example `recipes/blog`.
 * @property {any} manifest Parsed package.json, or `null` when the folder has none.
 * @property {string | null} installed Real path of the recipe's `node_modules/<name>`,
 *   or `null` when it is not installed.
 */

/**
 * Checks the recipes against the lockfile and the installed links. Pure: every input is given.
 *
 * @param {{
 *   recipes: RecipeFacts[],
 *   importers: Record<string, any>,
 *   packageName: string,
 *   packagePath: string,
 *   packageRoot: string,
 * }} input `importers` is the `importers` map of pnpm-lock.yaml; `packagePath` is the
 *   package folder relative to the repository root; `packageRoot` is its absolute real path.
 * @returns {string[]} One message per problem; empty when every recipe links the working tree.
 */
export function checkRecipeLinks({ recipes, importers, packageName, packagePath, packageRoot }) {
  /** @type {string[]} */
  const errors = [];
  if (recipes.length === 0) errors.push('no recipe folders found under recipes/');
  for (const { path, manifest, installed } of recipes) {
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
      errors.push(
        `${path} declares ${packageName} as "${range}"; keep a plain semver range so a copied recipe installs from npm`,
      );
      continue;
    }
    const importer = importers[path];
    if (!importer) {
      errors.push(
        `${path} is not a workspace member (pnpm-lock.yaml has no importer for it); list it in pnpm-workspace.yaml and run pnpm install`,
      );
      continue;
    }
    const expected = `link:${relative(path, packagePath).split(sep).join('/')}`;
    const locked =
      importer.dependencies?.[packageName]?.version ??
      importer.devDependencies?.[packageName]?.version;
    if (locked !== expected) {
      errors.push(
        `${path} resolves ${packageName}@${range} to ${locked ?? 'nothing'} in pnpm-lock.yaml, not the working tree (${expected}); does the range include the package's version?`,
      );
      continue;
    }
    if (installed !== packageRoot) {
      errors.push(
        `${path}/node_modules/${packageName} is ${installed ?? 'not installed'}, not ${packagePath}; run pnpm install`,
      );
    }
  }
  return errors;
}

/**
 * The facts `checkRecipeLinks` needs, read from this repository.
 *
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 */
export function readRepositoryFacts(repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  const lockfile = parse(readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8'));
  const recipesRoot = join(repoRoot, 'recipes');
  /** @type {RecipeFacts[]} */
  const recipes = readdirSync(recipesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const folder = join(recipesRoot, name);
      const manifestFile = join(folder, 'package.json');
      const link = join(folder, 'node_modules', pkg.name);
      return {
        path: `recipes/${name}`,
        manifest: existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null,
        installed: existsSync(link) ? realpathSync(link) : null,
      };
    });
  return {
    recipes,
    importers: lockfile?.importers ?? {},
    packageName: String(pkg.name),
    packagePath: relative(repoRoot, packageRoot).split(sep).join('/'),
    packageRoot: realpathSync(packageRoot),
  };
}

if (isEntryPoint(import.meta.url)) {
  const facts = readRepositoryFacts();
  const errors = checkRecipeLinks(facts);
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log(
    `${facts.recipes.length} recipes are workspace members and link ${facts.packageName} from ${facts.packagePath}.`,
  );
}
