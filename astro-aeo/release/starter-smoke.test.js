// @ts-check
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { REPO_ROOT } from '../ops/lib/paths.mjs';
import { SMOKE_TEMPLATES, STARTER_COMMAND, withTarball } from './starter-smoke.mjs';

const scaffolded = `${JSON.stringify({ name: 'blog-site', private: true, scripts: { build: 'astro build' }, dependencies: { astro: '^7.4.13', 'astro-aeo': '^2.1.0' } }, null, 2)}\n`;

describe('withTarball', () => {
  test('swaps the pinned astro-aeo for the tarball and keeps every other byte', () => {
    expect(withTarball(scaffolded, { version: '2.1.0', tarball: '/tmp/pack/astro-aeo-2.1.0.tgz' })).toBe(scaffolded.replace('"^2.1.0"', '"file:/tmp/pack/astro-aeo-2.1.0.tgz"'));
  });

  test('fails unless the starter pinned ^<version in astro-aeo/package.json>', () => {
    expect(() => withTarball(scaffolded, { version: '2.2.0', tarball: '/tmp/x.tgz' })).toThrow('the scaffolded project declares astro-aeo ^2.1.0, not ^2.2.0');
    expect(() => withTarball('{"dependencies":{}}', { version: '2.1.0', tarball: '/tmp/x.tgz' })).toThrow('declares astro-aeo undefined');
  });
});

describe('the starter it runs', () => {
  test('is the bin of bundles/create-astro-aeo, run from the working tree', () => {
    const root = join(REPO_ROOT, 'bundles', 'create-astro-aeo');
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.private).toBe(true);
    expect(resolve(root, pkg.bin['create-astro-aeo'])).toBe(STARTER_COMMAND);
    expect(existsSync(STARTER_COMMAND)).toBe(true);
  });

  test('scaffolds templates that are examples of this repository', () => {
    for (const template of SMOKE_TEMPLATES) {
      expect(existsSync(join(REPO_ROOT, 'examples', template, 'package.json'))).toBe(true);
    }
  });
});
