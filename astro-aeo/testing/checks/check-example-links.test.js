// @ts-check
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

describe('readRepositoryFacts', () => {
  test('counts only folders whose package.json git tracks and the checkout has', () => {
    const repo = mkdtempSync(join(tmpdir(), 'astro-aeo-example-links-'));
    try {
      /** @param {string} path @param {string} text */
      const put = (path, text) => {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), text);
      };
      const manifest = (/** @type {string} */ name) => JSON.stringify({ name, dependencies: { 'astro-aeo': '^2.0.0' } });
      put('astro-aeo/package.json', JSON.stringify({ name: 'astro-aeo', version: '2.0.0' }));
      put('pnpm-lock.yaml', `importers:\n  examples/blog:\n    dependencies:\n      astro-aeo:\n        specifier: ^2.0.0\n        version: ${LINK}\n`);
      put('examples/blog/package.json', manifest('blog'));
      put('examples/gone/package.json', manifest('gone'));
      execFileSync('git', ['init', '--quiet'], { cwd: repo });
      execFileSync('git', ['add', '--', 'examples/blog/package.json', 'examples/gone/package.json'], { cwd: repo });
      // Deleted from the checkout but not yet from git.
      rmSync(join(repo, 'examples', 'gone'), { recursive: true });
      // Left behind by a branch without that example: ignored output, and an untracked manifest.
      put('examples/stray/dist/index.html', '<p>old</p>');
      put('examples/stray/node_modules/astro/package.json', '{}');
      put('examples/untracked/package.json', manifest('untracked'));

      const facts = readRepositoryFacts(repo, join(repo, 'astro-aeo'));
      expect(facts.examples.map((entry) => entry.path)).toEqual(['examples/blog']);
      expect(checkExampleLinks(facts)).toEqual([`examples/blog/node_modules/astro-aeo is not installed, not astro-aeo; run pnpm install`]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test('reads the importers from the last document when pnpm pins itself in the lockfile', () => {
    const repo = mkdtempSync(join(tmpdir(), 'astro-aeo-example-links-'));
    try {
      /** @param {string} path @param {string} text */
      const put = (path, text) => {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), text);
      };
      put('astro-aeo/package.json', JSON.stringify({ name: 'astro-aeo', version: '2.0.0' }));
      const pin = `---\nlockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    packageManagerDependencies:\n      pnpm:\n        specifier: 12.29.0\n        version: 12.29.0\n`;
      const graph = `---\nlockfileVersion: '9.0'\n\nimporters:\n  examples/blog:\n    dependencies:\n      astro-aeo:\n        specifier: ^2.0.0\n        version: ${LINK}\n`;
      put('pnpm-lock.yaml', `${pin}\n${graph}`);
      execFileSync('git', ['init', '--quiet'], { cwd: repo });

      const facts = readRepositoryFacts(repo, join(repo, 'astro-aeo'));
      expect(facts.importers['examples/blog'].dependencies['astro-aeo'].version).toBe(LINK);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  // The YAML parser collects errors instead of throwing, which would leave a partial graph.
  test('refuses a lockfile with a syntax error in any document', () => {
    const repo = mkdtempSync(join(tmpdir(), 'astro-aeo-example-links-'));
    try {
      mkdirSync(join(repo, 'astro-aeo'));
      writeFileSync(join(repo, 'astro-aeo', 'package.json'), JSON.stringify({ name: 'astro-aeo', version: '2.0.0' }));
      writeFileSync(join(repo, 'pnpm-lock.yaml'), `---\nlockfileVersion: '9.0'\n---\nimporters:\n  examples/blog:\n    dependencies: [unclosed\n`);
      execFileSync('git', ['init', '--quiet'], { cwd: repo });
      expect(() => readRepositoryFacts(repo, join(repo, 'astro-aeo'))).toThrow();
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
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
