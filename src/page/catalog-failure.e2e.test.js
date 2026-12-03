import { beforeAll, describe, expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASTRO_BIN, PACKAGE_ROOT, fixture } from '../../test/setup/paths.js';

const FIXTURE = fixture('sites', 'catalog-failures');

describe('catalog import failures', () => {
  beforeAll(() => {
    execFileSync('node', [ASTRO_BIN, 'build', '--root', FIXTURE], {
      cwd: PACKAGE_ROOT,
      stdio: 'ignore',
    });
  });

  test('do not fail the build or suppress healthy catalogs', () => {
    const corpus = readFileSync(join(FIXTURE, 'dist/llms-full.txt'), 'utf8');
    expect(corpus).toContain('# Healthy catalog');
    expect(corpus).toContain('Healthy catalog source.');
  });

  test('are retained as one diagnostic per failed module', () => {
    const manifest = JSON.parse(
      readFileSync(join(FIXTURE, '.astro/aeo-cache/diagnostics-v1.json'), 'utf8'),
    );
    const failures = manifest.diagnostics.filter(
      (diagnostic) => diagnostic.code === 'catalog-load-failed',
    );
    expect(failures.map((failure) => failure.sourcePath).sort()).toEqual([
      './src/missing-catalog.js',
      './src/syntax-catalog.js',
      './src/throwing-catalog.js',
    ]);
  });
});
