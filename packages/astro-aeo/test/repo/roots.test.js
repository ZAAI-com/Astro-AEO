// @ts-check
import { accessSync, constants, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ASTRO_BIN, CLI_BIN, PACKAGE_ROOT, REPO_ROOT, fixture } from '../setup/paths.js';

describe('repository roots', () => {
  test('PACKAGE_ROOT is the astro-aeo package', () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('astro-aeo');
  });

  test('REPO_ROOT holds the pnpm workspace file', () => {
    expect(existsSync(join(REPO_ROOT, 'pnpm-workspace.yaml'))).toBe(true);
  });

  test('both roots are absolute without a trailing slash', () => {
    for (const root of [PACKAGE_ROOT, REPO_ROOT]) {
      expect(isAbsolute(root), root).toBe(true);
      expect(root.endsWith('/') || root.endsWith('\\'), root).toBe(false);
    }
  });

  // The package is a member of the pnpm workspace, two levels below the repository root.
  test('the package sits in packages/astro-aeo of the workspace', () => {
    expect(relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/')).toBe('packages/astro-aeo');
  });

  test('fixture() resolves an existing fixture directory', () => {
    expect(statSync(fixture('sites', 'demo')).isDirectory()).toBe(true);
  });

  test('ASTRO_BIN is an existing file', () => {
    expect(statSync(ASTRO_BIN).isFile()).toBe(true);
  });

  test('CLI_BIN is an existing executable file', () => {
    expect(statSync(CLI_BIN).isFile()).toBe(true);
    expect(() => accessSync(CLI_BIN, constants.X_OK)).not.toThrow();
  });
});

/**
 * Whether a line locates a root by counting `..` from its own file, for example
 * `resolve(dirname(fileURLToPath(import.meta.url)), '../..')` or `new URL('../x', import.meta.url)`.
 *
 * @param {string} line
 */
function countsUpFromItself(line) {
  return line.includes('import.meta.url') && /['"`]\.\.(?:[/'"`]|$)/.test(line);
}

/**
 * Whether a line turns its own location into a folder above it, for example
 * `fileURLToPath(new URL('../../', import.meta.url))`. A test may still name a sibling file
 * this way (`new URL('../serving/fallback.js', import.meta.url)`).
 *
 * @param {string} line
 */
function climbsToAFolder(line) {
  return line.includes('import.meta.url') && /['"`](?:\.\.\/)*\.\.\/?['"`]/.test(line);
}

/**
 * @param {string} directory
 * @param {string} [skip] A folder to leave out.
 * @returns {string[]}
 */
function scripts(directory, skip) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (path === skip) return [];
    if (entry.isDirectory()) return scripts(path, skip);
    return /\.(?:m?js)$/.test(entry.name) ? [path] : [];
  });
}

describe('tool roots', () => {
  test('the detector recognizes both ways of counting up', () => {
    expect(
      countsUpFromItself(
        "const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');",
      ),
    ).toBe(true);
    expect(
      countsUpFromItself("const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');"),
    ).toBe(true);
    expect(
      countsUpFromItself(
        "readFileSync(new URL('../../../.tool-versions', import.meta.url), 'utf8');",
      ),
    ).toBe(true);
    expect(
      countsUpFromItself("createRequire(import.meta.url).resolve('@changesets/cli/package.json')"),
    ).toBe(false);
    expect(
      countsUpFromItself(
        'if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();',
      ),
    ).toBe(false);
  });

  // Only the helper may find a root from its own location; every other tool imports it,
  // so the roots stay right when a tool moves or the package moves into a workspace.
  test('kit scripts and benchmarks take their roots from kit/scripts/lib/paths.mjs', () => {
    const helper = join(PACKAGE_ROOT, 'kit/scripts/lib/paths.mjs');
    const files = [
      ...scripts(join(PACKAGE_ROOT, 'kit/scripts')),
      ...scripts(join(PACKAGE_ROOT, 'kit/benchmarks')),
    ].filter((file) => file !== helper);
    expect(files.length).toBeGreaterThan(30);
    const offenders = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          countsUpFromItself(line) ? [`${relative(PACKAGE_ROOT, file)}:${index + 1}`] : [],
        ),
    );
    expect(offenders).toEqual([]);
  });

  test('the folder detector spares a sibling file', () => {
    expect(climbsToAFolder("const ROOT = fileURLToPath(new URL('../../', import.meta.url));")).toBe(
      true,
    );
    expect(
      climbsToAFolder("const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');"),
    ).toBe(true);
    expect(
      climbsToAFolder(
        "const FALLBACK = fileURLToPath(new URL('../serving/fallback.js', import.meta.url));",
      ),
    ).toBe(false);
  });

  // Tests take the roots from test/setup/paths.js, so a moved test keeps finding the package.
  test('tests take their roots from test/setup/paths.js', () => {
    const self = join(PACKAGE_ROOT, 'test/repo/roots.test.js');
    const fixtures = join(PACKAGE_ROOT, 'test/fixtures');
    const files = [
      ...scripts(join(PACKAGE_ROOT, 'src')).filter((file) => file.endsWith('.test.js')),
      ...scripts(join(PACKAGE_ROOT, 'test'), fixtures),
    ].filter((file) => file !== self);
    expect(files.length).toBeGreaterThan(150);
    const offenders = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          climbsToAFolder(line) ? [`${relative(PACKAGE_ROOT, file)}:${index + 1}`] : [],
        ),
    );
    expect(offenders).toEqual([]);
  });
});
