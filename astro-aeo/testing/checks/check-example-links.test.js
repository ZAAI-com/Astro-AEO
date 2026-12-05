// @ts-check
import { describe, expect, test } from 'vitest';
import { checkExampleLinks, readRepositoryFacts } from './check-example-links.mjs';

const PACKAGE_ROOT = '/repo/astro-aeo';
const LINK = 'link:../../astro-aeo';

/**
 * An example that passes every rule, with fields replaced by `overrides`.
 *
 * @param {Partial<import('./check-example-links.mjs').ExampleFacts>} [overrides]
 */
function example(overrides = {}) {
  return {
    path: 'examples/blog',
    manifest: { name: 'astro-aeo-example-blog', dependencies: { 'astro-aeo': '^2.0.0' } },
    installed: PACKAGE_ROOT,
    ...overrides,
  };
}

/**
 * @param {import('./check-example-links.mjs').ExampleFacts[]} examples
 * @param {Record<string, any>} [importers]
 */
function check(examples, importers) {
  return checkExampleLinks({
    examples,
    importers: importers ?? {
      'examples/blog': { dependencies: { 'astro-aeo': { specifier: '^2.0.0', version: LINK } } },
    },
    packageName: 'astro-aeo',
    packagePath: 'astro-aeo',
    packageRoot: PACKAGE_ROOT,
  });
}

describe('checkExampleLinks', () => {
  test('passes a member that links the working tree', () => {
    expect(check([example()])).toEqual([]);
  });

  test('fails when no example folder exists', () => {
    expect(check([])).toEqual(['no example folders found under examples/']);
  });

  test('fails when the lockfile resolves a registry copy', () => {
    const importers = {
      'examples/blog': { dependencies: { 'astro-aeo': { specifier: '^2.0.0', version: '2.0.1' } } },
    };
    expect(check([example()], importers)).toEqual(["examples/blog resolves astro-aeo@^2.0.0 to 2.0.1 in pnpm-lock.yaml, not the working tree (link:../../astro-aeo); does the range include the package's version?"]);
  });

  test('fails when an example folder is not a workspace member', () => {
    expect(check([example()], {})).toEqual(['examples/blog is not a workspace member (pnpm-lock.yaml has no importer for it); list it in pnpm-workspace.yaml and run pnpm install']);
  });

  test('fails when the installed link points elsewhere or is missing', () => {
    expect(check([example({ installed: '/store/astro-aeo@2.0.1/node_modules/astro-aeo' })])).toEqual(['examples/blog/node_modules/astro-aeo is /store/astro-aeo@2.0.1/node_modules/astro-aeo, not astro-aeo; run pnpm install']);
    expect(check([example({ installed: null })])).toEqual(['examples/blog/node_modules/astro-aeo is not installed, not astro-aeo; run pnpm install']);
  });

  test('requires a plain semver range, so a copied example still installs from npm', () => {
    for (const range of ['workspace:*', 'link:../../astro-aeo', 'file:../x', 'a/b']) {
      const manifest = { dependencies: { 'astro-aeo': range } };
      expect(check([example({ manifest })])).toEqual([`examples/blog declares astro-aeo as "${range}"; keep a plain semver range so a copied example installs from npm`]);
    }
  });

  test('fails when a folder has no manifest or no astro-aeo dependency', () => {
    expect(check([example({ manifest: null })])).toEqual(['examples/blog has no package.json, so it cannot be a workspace member']);
    expect(check([example({ manifest: { dependencies: { astro: '^7.4.13' } } })])).toEqual(['examples/blog does not depend on astro-aeo']);
  });
});

describe('this repository', () => {
  test('every example is a workspace member that links the working tree', () => {
    const facts = readRepositoryFacts();
    expect(facts.examples.length).toBe(14);
    expect(facts.packagePath).toBe('astro-aeo');
    expect(checkExampleLinks(facts)).toEqual([]);
  });
});
