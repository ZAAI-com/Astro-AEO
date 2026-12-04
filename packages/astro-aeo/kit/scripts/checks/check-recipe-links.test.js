// @ts-check
import { describe, expect, test } from 'vitest';
import { checkRecipeLinks, readRepositoryFacts } from './check-recipe-links.mjs';

const PACKAGE_ROOT = '/repo/packages/astro-aeo';
const LINK = 'link:../../packages/astro-aeo';

/**
 * A recipe that passes every rule, with fields replaced by `overrides`.
 *
 * @param {Partial<import('./check-recipe-links.mjs').RecipeFacts>} [overrides]
 */
function recipe(overrides = {}) {
  return {
    path: 'recipes/blog',
    manifest: { name: 'astro-aeo-recipe-blog', dependencies: { 'astro-aeo': '^2.0.0' } },
    installed: PACKAGE_ROOT,
    ...overrides,
  };
}

/**
 * @param {import('./check-recipe-links.mjs').RecipeFacts[]} recipes
 * @param {Record<string, any>} [importers]
 */
function check(recipes, importers) {
  return checkRecipeLinks({
    recipes,
    importers: importers ?? {
      'recipes/blog': { dependencies: { 'astro-aeo': { specifier: '^2.0.0', version: LINK } } },
    },
    packageName: 'astro-aeo',
    packagePath: 'packages/astro-aeo',
    packageRoot: PACKAGE_ROOT,
  });
}

describe('checkRecipeLinks', () => {
  test('passes a member that links the working tree', () => {
    expect(check([recipe()])).toEqual([]);
  });

  test('fails when no recipe folder exists', () => {
    expect(check([])).toEqual(['no recipe folders found under recipes/']);
  });

  test('fails when the lockfile resolves a registry copy', () => {
    const importers = {
      'recipes/blog': { dependencies: { 'astro-aeo': { specifier: '^2.0.0', version: '2.0.1' } } },
    };
    expect(check([recipe()], importers)).toEqual([
      "recipes/blog resolves astro-aeo@^2.0.0 to 2.0.1 in pnpm-lock.yaml, not the working tree (link:../../packages/astro-aeo); does the range include the package's version?",
    ]);
  });

  test('fails when a recipe folder is not a workspace member', () => {
    expect(check([recipe()], {})).toEqual([
      'recipes/blog is not a workspace member (pnpm-lock.yaml has no importer for it); list it in pnpm-workspace.yaml and run pnpm install',
    ]);
  });

  test('fails when the installed link points elsewhere or is missing', () => {
    expect(check([recipe({ installed: '/store/astro-aeo@2.0.1/node_modules/astro-aeo' })])).toEqual(
      [
        'recipes/blog/node_modules/astro-aeo is /store/astro-aeo@2.0.1/node_modules/astro-aeo, not packages/astro-aeo; run pnpm install',
      ],
    );
    expect(check([recipe({ installed: null })])).toEqual([
      'recipes/blog/node_modules/astro-aeo is not installed, not packages/astro-aeo; run pnpm install',
    ]);
  });

  test('requires a plain semver range, so a copied recipe still installs from npm', () => {
    for (const range of ['workspace:*', 'link:../../packages/astro-aeo', 'file:../x', 'a/b']) {
      const manifest = { dependencies: { 'astro-aeo': range } };
      expect(check([recipe({ manifest })])).toEqual([
        `recipes/blog declares astro-aeo as "${range}"; keep a plain semver range so a copied recipe installs from npm`,
      ]);
    }
  });

  test('fails when a folder has no manifest or no astro-aeo dependency', () => {
    expect(check([recipe({ manifest: null })])).toEqual([
      'recipes/blog has no package.json, so it cannot be a workspace member',
    ]);
    expect(check([recipe({ manifest: { dependencies: { astro: '^7.4.13' } } })])).toEqual([
      'recipes/blog does not depend on astro-aeo',
    ]);
  });
});

describe('this repository', () => {
  test('every recipe is a workspace member that links the working tree', () => {
    const facts = readRepositoryFacts();
    expect(facts.recipes.length).toBe(14);
    expect(facts.packagePath).toBe('packages/astro-aeo');
    expect(checkRecipeLinks(facts)).toEqual([]);
  });
});
