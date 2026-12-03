// @ts-check
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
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

  // Until the monorepo move the package is the repository.
  test('the roots coincide in the current layout', () => {
    expect(PACKAGE_ROOT).toBe(REPO_ROOT);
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
